import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import {
  ChatClient,
  database,
  type Session,
  signIn,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * What a user who is not an admin sees of usage (production build, mock
 * model): credits, and nothing else. Every way a turn reaches them (the
 * POST's stream, a replay, the chat JSON, the page) carries the answer's
 * credits and the context as a percentage, and no token counts, costs or
 * nano-dollar fields. The sidebar's credit meter shows the plan and moves
 * when a turn ends, without a reload.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/** Usage keys a user must never receive: tokens, money, raw usage. */
const USAGE_KEYS = [
  "inputTokens",
  "outputTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "reasoningTokens",
  "totalTokens",
  "contextTokens",
  "cost",
  "costNanoUsd",
  "currency",
  "modelCalls",
  "toolCalls",
  "interruptedCalls",
  "durationMs",
  "timeToFirstTokenMs",
];

/**
 * Any of those keys, or any money-looking key (`…Cost…`, `…Usd…`), as a
 * JSON key: plain (`"inputTokens":`, a stream or JSON body) or escaped
 * inside a string (`\"inputTokens\":`, the RSC payload in the page's HTML),
 * plus any nano-dollar name anywhere.
 */
const FORBIDDEN = new RegExp(
  `\\\\*"(?:${USAGE_KEYS.join("|")}|[A-Za-z]*(?:Cost|Usd|USD)[A-Za-z]*)\\\\*"\\s*:|[Nn]ano[Uu]sd|nano_usd`,
);

test("the usage pattern catches plain and escaped keys", () => {
  for (const sample of [
    '{"inputTokens":12}',
    '{\\"usage\\":{\\"outputTokens\\":3}}',
    'self.__next_f.push([1,"{\\"cacheReadTokens\\":0,\\"x\\":1}"])',
    '{\\"cost\\":0.12}',
    '{"estimatedCost": 1}',
    '{\\\\\\"totalTokens\\\\\\":5}',
  ]) {
    expect(sample).toMatch(FORBIDDEN);
  }
  // Credits, a percentage and prose about costs are allowed.
  for (const sample of [
    '{\\"creditMicros\\":12,\\"contextPercent\\":4}',
    "The cost of living",
    '"cost"',
  ]) {
    expect(sample).not.toMatch(FORBIDDEN);
  }
});

async function rawGet(session: Session, path: string) {
  const response = await fetch(`${session.baseURL}${path}`, {
    headers: { cookie: session.cookie },
  });
  return { status: response.status, body: await response.text() };
}

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

const meter = (page: Page) =>
  page.locator('[data-slot="credit-meter"]').filter({ visible: true });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });

test("a user gets credits and no tokens, costs or raw usage", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "user-credits");
  const chat = new ChatClient(session);
  const chatId = crypto.randomUUID();

  // The POST's stream: credits and a percentage, nothing else of usage.
  const turn = await chat.send(chatId, "What time is it? mock:tool");
  expect(turn.status).toBe(200);
  expect(turn.finished).toBe(true);
  const stream = JSON.stringify(turn.chunks);
  expect(stream).not.toMatch(FORBIDDEN);
  expect(stream).toContain('"creditMicros"');
  expect(stream).toMatch(/"contextPercent":\d+/);
  await waitForIdle(db, chatId);

  const { rows } = await db.query<{ id: string; run_id: string }>(
    "select id, run_id from message where chat_id = $1 and role = 'assistant'",
    [chatId],
  );
  const answer = rows[0];
  expect(answer).toBeDefined();

  // A replay and the chat JSON: the same.
  const replay = await chat.reconnect(chatId, { runId: answer?.run_id });
  expect(JSON.stringify(replay.chunks)).not.toMatch(FORBIDDEN);
  expect(JSON.stringify(replay.chunks)).toContain('"creditMicros"');
  const json = await rawGet(session, `/api/chats/${chatId}`);
  expect(json.status).toBe(200);
  expect(json.body).not.toMatch(FORBIDDEN);
  const stored = JSON.parse(json.body) as {
    messages: {
      role: string;
      metadata?: { usage?: Record<string, unknown> };
    }[];
  };
  const usage = stored.messages.find((message) => message.role === "assistant")
    ?.metadata?.usage;
  expect(Object.keys(usage ?? {}).sort()).toEqual(
    ["contextPercent", "creditMicros", "model"].sort(),
  );
  expect(usage?.creditMicros).toBeGreaterThan(0);

  // The balance route: micro-credit numbers only.
  const balance = await rawGet(session, "/api/credits");
  expect(balance.status).toBe(200);
  const figures = JSON.parse(balance.body) as Record<string, number>;
  expect(Object.keys(figures).sort()).toEqual([
    "grantedMicros",
    "remainingMicros",
    "usedMicros",
  ]);
  expect(figures.usedMicros).toBeGreaterThan(0);
  expect(figures.remainingMicros).toBe(
    (figures.grantedMicros ?? 0) - (figures.usedMicros ?? 0),
  );
  // Anonymous: the ordinary 401.
  expect((await fetch(`${session.baseURL}/api/credits`)).status).toBe(401);

  // The page: the answer's credits, the meter, a percentage-only context
  // meter, and no usage anywhere in the HTML.
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page.goto(`/chat/${chatId}`, { waitUntil: "networkidle" });
  await expect(assistant(page)).toHaveCount(1);
  await expect(
    assistant(page).locator('[data-slot="message-credits"]'),
  ).toContainText(/\d credits$/);
  await expect(page.locator('[data-slot="message-usage-trigger"]')).toHaveCount(
    0,
  );
  await expect(meter(page)).toContainText("Free plan");
  await expect(meter(page)).toContainText(/ of [\d,]+ credits used/);
  const contextMeter = page.locator('[data-slot="context-meter"]');
  await expect(contextMeter).toHaveAttribute(
    "aria-label",
    /^Context: \d+% used$/,
  );
  const html = await page.content();
  expect(html).not.toMatch(FORBIDDEN);
  expect(html).not.toMatch(/\btokens?\b/i);
  // No dollar amount anywhere on screen (the HTML has RSC "$1" references).
  await expect(page.getByText(/\$\d/)).toHaveCount(0);

  // A turn from the page moves the meter without a reload.
  const before = await meter(page).textContent();
  await page.getByRole("textbox", { name: "Message" }).fill("Hello mock:long");
  await page.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(assistant(page)).toHaveCount(2);
  await expect(assistant(page).last()).not.toHaveAttribute(
    "data-status",
    "streaming",
    { timeout: 60_000 },
  );
  await expect(meter(page)).not.toHaveText(before ?? "");
  expect(await page.content()).not.toMatch(FORBIDDEN);
  expect(problems).toEqual([]);
});

test("an exhausted balance shows the same thing in the meter and the chat", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "user-credits-out");
  // A sign-up grant of nothing: the account has no credits at all.
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros) values ($1, 'signup', 0)",
    [session.userId],
  );
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(meter(page)).toContainText("No credits");
  await page.getByRole("textbox", { name: "Message" }).fill("Hello");
  await page.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(page.getByText("You're out of credits")).toBeVisible();
  // The refused request is the only console line (the browser's note of
  // the 402 status).
  expect(problems.filter((text) => !text.includes("402"))).toEqual([]);
});

test("the usage page shows what the user's credits paid for, in credits only", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "user-credits-usage");
  const chat = new ChatClient(session);
  const kept = crypto.randomUUID();
  const deleted = crypto.randomUUID();
  for (const [chatId, text] of [
    [kept, "Plan a trip mock:markdown"],
    [deleted, "Hello mock:long"],
  ] as const) {
    const turn = await chat.send(chatId, text);
    expect(turn.finished).toBe(true);
    await waitForIdle(db, chatId);
  }
  // Deleting a chat keeps its charges: they move to "Deleted chats".
  await db.query("delete from chat where id = $1", [deleted]);
  const { rows } = await db.query<{ used: string }>(
    "select sum(credit_micros)::text as used from charge where user_id = $1",
    [session.userId],
  );
  expect(Number(rows[0]?.used)).toBeGreaterThan(0);

  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page.goto("/settings/usage", { waitUntil: "networkidle" });
  await expect(page.getByRole("link", { name: "Usage" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText("Last 30 days")).toBeVisible();
  await expect(
    page.locator("#usage-days").getByText(/^[\d.,]+ credits$/),
  ).toBeVisible();
  await expect(
    page.getByRole("figure", { name: "Credits used per day" }),
  ).toBeVisible();
  const sources = page.locator('[data-slot="usage-sources"]');
  await expect(sources.getByRole("link")).toHaveCount(1);
  // The amount reads with its unit to a screen reader.
  await expect(sources.getByRole("link")).toHaveAccessibleName(
    /^Plan a trip [\d.,]+ credits$/,
  );
  await expect(sources).toContainText("Deleted chats");
  const html = await page.content();
  expect(html).not.toMatch(FORBIDDEN);
  expect(html).not.toMatch(/\btokens?\b/i);
  await expect(page.getByText(/\$\d/)).toHaveCount(0);

  // A row opens its chat.
  await sources.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/chat/${kept}$`));
  expect(problems).toEqual([]);

  // Anonymous: sign-in, with the way back.
  await page.context().clearCookies();
  await page.goto("/settings/usage");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Fusage$/);
});
