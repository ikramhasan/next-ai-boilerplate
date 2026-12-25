import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import {
  MOCK_MESSAGE_TOKENS,
  MOCK_PREFIX_TOKENS,
  MOCK_UNCACHED_TOKENS,
} from "../src/lib/ai/mock/scenarios.ts";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Compaction, in a real browser, against the mock model (AI_MOCK=true).
 * `mock:compact` makes the server compact the turn as a real threshold
 * would:
 *
 * - the answer waits on "Summarizing earlier messages", then shows the
 *   divider and an answer that read the summary, and every message stays
 *   on screen (also after a reload);
 * - the summary is stored for that user message, and its call is charged
 *   into the answer (purpose `compaction`, its cache reads included);
 * - a stop while the summary is written ends the turn at once and frees
 *   the chat for the next message;
 * - the next turn starts from the summary (no second call), and so does a
 *   regeneration of the compacted answer, which keeps the divider.
 *
 * "Compact now", in the composer's context ring: offered on a long chat
 * only, it writes no message, shows the divider under the latest answer,
 * and the next message starts from the summary; it survives a reload, can
 * be stopped, and messages sent meanwhile wait for it.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const user = (page: Page) =>
  page.locator('[data-role="user"]').filter({ visible: true });
const divider = (page: Page) =>
  page.locator('[data-notice="compacted"]').filter({ visible: true });

async function answered(page: Page) {
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "completed",
    { timeout: 60_000 },
  );
}

async function send(page: Page, text: string) {
  const before = await assistant(page).count();
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(assistant(page)).toHaveCount(before + 1);
}

async function callsOf(chatId: string) {
  const { rows } = await db.query<{ purpose: string }>(
    `select mc.purpose from model_call mc join run r on r.id = mc.run_id
     where r.chat_id = $1 and mc.purpose <> 'title' order by mc.started_at`,
    [chatId],
  );
  return rows.map((row) => row.purpose);
}

test("a long chat compacts, keeps every message and answers from the summary", async ({
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  const session = await signIn(db, baseURL ?? "", "compaction");
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );

  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill("Planning a trip to Kyoto with my sister.");
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = page.url().split("/").at(-1) ?? "";
  await answered(page);
  await send(page, "We also want a day in Nara.");
  await answered(page);

  await send(page, "mock:compact Where are we going?");
  await expect(page.getByText("Summarizing earlier messages")).toBeVisible();
  await answered(page);
  await expect(divider(page)).toHaveCount(1);
  await expect(divider(page)).toHaveText("Earlier messages summarized");
  await expect(assistant(page).last()).toContainText(
    'The user last said: "We also want a day in Nara."',
  );
  await expect(user(page)).toHaveCount(3);

  const { rows: stored } = await db.query<{ text: string }>(
    `select m.parts -> -1 ->> 'text' as text from chat_compaction c
     join message m on m.id = c.message_id where c.chat_id = $1`,
    [chatId],
  );
  expect(stored.map((row) => row.text)).toEqual([
    "mock:compact Where are we going?",
  ]);
  expect(await callsOf(chatId)).toEqual(["chat", "chat", "compaction", "chat"]);

  // The summary's cache reads are billed (the SDK leaves them out), and the
  // answer's credits are its summary's plus its own.
  const { rows: billed } = await db.query<{
    purpose: string;
    cache_read: string;
    credits: string;
    shown: string | null;
  }>(
    `select mc.purpose, mc.cache_read_tokens as cache_read,
       mc.credit_micros as credits,
       m.metadata -> 'usage' ->> 'creditMicros' as shown
     from model_call mc join run r on r.id = mc.run_id
     join message m on m.id = r.assistant_message_id
     where r.chat_id = $1 and r.id = (
       select run_id from model_call where purpose = 'compaction'
       and run_id in (select id from run where chat_id = $1))
     and mc.purpose <> 'title'`,
    [chatId],
  );
  const summaryCall = billed.find((row) => row.purpose === "compaction");
  expect(Number(summaryCall?.cache_read)).toBeGreaterThan(0);
  expect(Number(billed[0]?.shown)).toBe(
    billed.reduce((sum, row) => sum + Number(row.credits), 0),
  );

  // The next turn reads the summary (the block, the compacted turn and the
  // new message: four messages, not seven), with no second summary call.
  await send(page, "Tell me about Osaka.");
  await answered(page);
  expect(await callsOf(chatId)).toEqual([
    "chat",
    "chat",
    "compaction",
    "chat",
    "chat",
  ]);
  const { rows: last } = await db.query<{ input: string }>(
    `select mc.input_tokens as input from model_call mc join run r on r.id = mc.run_id
     where r.chat_id = $1 order by mc.started_at desc limit 1`,
    [chatId],
  );
  expect(Number(last[0]?.input)).toBe(
    MOCK_UNCACHED_TOKENS + MOCK_PREFIX_TOKENS + 4 * MOCK_MESSAGE_TOKENS,
  );

  // Everything is still on screen after a reload.
  await page.reload({ waitUntil: "networkidle" });
  await expect(user(page)).toHaveCount(4);
  await expect(divider(page)).toHaveCount(1);

  expect(problems).toEqual([]);
});

test("a regeneration of a compacted answer starts from the same summary", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "compaction-regen");
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill("First question.");
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = page.url().split("/").at(-1) ?? "";
  await answered(page);
  await send(page, "mock:compact Second question.");
  await answered(page);
  await expect(divider(page)).toHaveCount(1);

  await assistant(page)
    .last()
    .getByRole("button", { name: "Regenerate" })
    .click();
  await answered(page);
  await expect(divider(page)).toHaveCount(1);
  await expect(assistant(page).last()).toContainText(
    "I'm working from a summary",
  );
  expect(await callsOf(chatId)).toEqual(["chat", "compaction", "chat", "chat"]);
});

test("a stop while the summary is written ends the turn at once", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "compaction-stop");
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill("First question.");
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = page.url().split("/").at(-1) ?? "";
  await answered(page);

  await send(page, "mock:compact Second question.");
  await expect(page.getByText("Summarizing earlier messages")).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "stopped",
  );
  await expect(divider(page)).toHaveCount(0);

  // The chat is free at once; the next answer starts normally.
  await send(page, "Third question.");
  await answered(page);
  // The summary finished in the background and was kept for that message.
  await expect
    .poll(async () => {
      const { rows } = await db.query(
        "select 1 from chat_compaction where chat_id = $1",
        [chatId],
      );
      return rows.length;
    })
    .toBe(1);
});

/** Signed in, with one finished answer; the chat's id. */
async function chatWithAnswer(page: Page, baseURL: string, label: string) {
  const session = await signIn(db, baseURL, label);
  await page.context().addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill("We are going to Kyoto.");
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await answered(page);
  const chatId = page.url().split("/").at(-1) ?? "";
  await expect
    .poll(async () => {
      const { rows } = await db.query(
        "select 1 from chat where id = $1 and active_run_id is null",
        [chatId],
      );
      return rows.length;
    })
    .toBe(1);
  return chatId;
}

/**
 * Make the chat as long as `tokens` for the context ring (the mock's own
 * figures are tiny); `slow` makes its summary slow too. Then load it.
 */
async function makeLong(page: Page, chatId: string, { slow = false } = {}) {
  await db.query(
    `update message set metadata =
       jsonb_set(metadata, '{usage,contextTokens}', '300000')
     where chat_id = $1 and role = 'assistant'`,
    [chatId],
  );
  if (slow) {
    await db.query(
      `update message set parts = '[{"type":"text","text":"mock:slow Kyoto"}]'
       where chat_id = $1 and role = 'user'`,
      [chatId],
    );
  }
  await page.reload({ waitUntil: "networkidle" });
}

const ring = (page: Page) =>
  page.locator('[data-slot="context-meter"]').filter({ visible: true });
const compactButton = (page: Page) =>
  page.getByRole("button", { name: "Compact now" });
const summarizing = (page: Page) =>
  page.getByText("Summarizing earlier messages").filter({ visible: true });

async function compactNow(page: Page) {
  await ring(page).click();
  await compactButton(page).click();
  await expect(summarizing(page)).toBeVisible();
}

test("Compact now summarizes the chat, and the next message starts from it", async ({
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      problems.push(message.text());
    }
  });
  const chatId = await chatWithAnswer(page, baseURL ?? "", "compact-now");

  // A short chat: the ring's figures, and nothing to press.
  await ring(page).click();
  await expect(page.getByText(/^Context · /)).toBeVisible();
  await expect(compactButton(page)).toHaveCount(0);

  await makeLong(page, chatId);
  await expect(ring(page)).toHaveAttribute("aria-label", "Context: 30% used");
  await compactNow(page);
  await expect(divider(page)).toHaveCount(1);
  await expect(summarizing(page)).toHaveCount(0);
  // No message of its own, and the ring says what is left.
  await expect(assistant(page)).toHaveCount(1);
  await expect(user(page)).toHaveCount(1);
  await expect(ring(page)).toHaveAttribute("aria-label", "Context: 1% used");
  expect(await callsOf(chatId)).toEqual(["chat", "compaction"]);

  // Its cost is on the answer it goes through.
  const { rows: cost } = await db.query<{ shown: string; charged: string }>(
    `select m.metadata -> 'usage' ->> 'creditMicros' as shown,
       (select sum(mc.credit_micros) from model_call mc
        join run r on r.id = mc.run_id
        where r.chat_id = $1 and mc.purpose <> 'title') as charged
     from message m where m.chat_id = $1 and m.role = 'assistant'`,
    [chatId],
  );
  expect(Number(cost[0]?.shown)).toBe(Number(cost[0]?.charged));

  // Once is enough, also after a reload.
  await page.reload({ waitUntil: "networkidle" });
  await expect(divider(page)).toHaveCount(1);
  await ring(page).click();
  await expect(page.getByText(/^Context · /)).toBeVisible();
  await expect(compactButton(page)).toHaveCount(0);

  // (`mock:compact` answers with the summary it read; nothing is left to
  // summarize, so it makes no second one.)
  await send(page, "mock:compact Where are we going?");
  await answered(page);
  await expect(assistant(page).last()).toContainText(
    'The user last said: "We are going to Kyoto."',
  );
  expect(await callsOf(chatId)).toEqual(["chat", "compaction", "chat"]);
  expect(problems).toEqual([]);
});

test("a summary asked for survives a reload and can be stopped", async ({
  page,
  baseURL,
}) => {
  const chatId = await chatWithAnswer(page, baseURL ?? "", "compact-now-stop");
  await makeLong(page, chatId, { slow: true });
  await compactNow(page);

  await page.reload();
  await expect(summarizing(page)).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(summarizing(page)).toHaveCount(0);
  await expect(divider(page)).toHaveCount(0);
  await expect(assistant(page)).toHaveCount(1);
  const { rows } = await db.query(
    "select 1 from chat_compaction where chat_id = $1",
    [chatId],
  );
  expect(rows).toHaveLength(0);

  // Nothing was lost: it is offered again, and the chat goes on.
  await ring(page).click();
  await expect(compactButton(page)).toBeVisible();
  await send(page, "And Nara?");
  await answered(page);
});

test("a message sent while the summary is written waits for it", async ({
  page,
  baseURL,
}) => {
  const chatId = await chatWithAnswer(page, baseURL ?? "", "compact-now-queue");
  await makeLong(page, chatId, { slow: true });
  await compactNow(page);
  await composer(page).fill("mock:compact Where are we going?");
  await composer(page).press("Enter");
  await expect(page.getByLabel("Queued messages")).toBeVisible();

  await expect(divider(page)).toHaveCount(1, { timeout: 60_000 });
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);
  await expect(assistant(page).last()).toContainText(
    "I'm working from a summary",
  );
  expect(await callsOf(chatId)).toEqual(["chat", "compaction", "chat"]);
});
