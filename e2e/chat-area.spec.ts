import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { letTimePass } from "./admin-helpers.mts";
import {
  database,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The chat area (src/components/chat/chat-area.tsx): a hard load brings
 * the conversation and the list as HTML (the page's own screen is the
 * server's, hydrated without a warning), and the last chats opened stay
 * mounted but hidden, so coming back keeps their scroll position and
 * draft, and a hidden chat never marks itself read.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !turnstileFrameNotLoaded(message)
    ) {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function addSessionCookies(context: BrowserContext, session: Session) {
  await context.addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
}

/** A chat of `turns` question-and-answer pairs, the last answer marked. */
async function seedChat(
  userId: string,
  title: string,
  words: string,
  turns = 1,
) {
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  // Long enough that a few turns scroll.
  const filler = Array.from(
    { length: 12 },
    (_, line) => `Line ${line + 1} of the answer about ${words}.`,
  ).join("\n\n");
  let parent: string | null = null;
  for (let turn = 0; turn < turns; turn++) {
    const question = crypto.randomUUID();
    const answer = crypto.randomUUID();
    const last = turn === turns - 1;
    await db.query(
      `insert into message (id, chat_id, parent_id, role, parts, status)
       values ($1, $3, $4, 'user', $5, 'completed'),
              ($2, $3, $1, 'assistant', $6, 'completed')`,
      [
        question,
        answer,
        chatId,
        parent,
        JSON.stringify([
          { type: "text", text: `Question ${turn + 1} about ${words}` },
        ]),
        JSON.stringify([
          {
            type: "text",
            text: last ? `Answer about ${words}` : `${filler}`,
          },
        ]),
      ],
    );
    parent = answer;
  }
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    parent,
    chatId,
  ]);
  return chatId;
}

const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Conversations" });
const chatLink = (page: Page, title: string) =>
  sidebar(page).getByRole("link", { name: title });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const viewport = (page: Page) =>
  page
    .locator('[data-slot="message-scroller-viewport"]')
    .filter({ visible: true });

test("a hard load has the conversation and the list in its HTML", async ({
  browser,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "area-html");
  const chatId = await seedChat(session.userId, "Served chat", "served words");

  // Without JavaScript: both are in the document the server sent.
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  await addSessionCookies(noScript, session);
  const page = await noScript.newPage();
  await page.goto(`/chat/${chatId}`);
  const html = await page.content();
  expect(html).toContain("Answer about served words");
  expect(html).toContain(`href="/chat/${chatId}"`);
  await noScript.close();

  // With the app's scripts held back (React's inline scripts still run):
  // the list is on screen before anything hydrates.
  const held = await browser.newContext();
  await addSessionCookies(held, session);
  await held.route(/\/_next\/static\/.*\.js(\?|$)/, (route) => route.abort());
  const heldPage = await held.newPage();
  await heldPage.goto(`/chat/${chatId}`);
  await expect(chatLink(heldPage, "Served chat")).toBeVisible();
  await expect(heldPage.getByText("Answer about served words")).toBeAttached();
  await held.close();
});

test("hard loads hydrate without a warning", async ({ page, baseURL }) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "area-hydrate");
  await addSessionCookies(page.context(), session);
  const chatId = await seedChat(
    session.userId,
    "Hydrated chat",
    "hydration",
    14,
  );
  await page.goto(`/chat/${chatId}`);
  await expect(assistant(page).last()).toContainText("Answer about hydration");
  // Its recent end, as the server rendered it (`message-window.ts`).
  expect(await assistant(page).count()).toBeLessThan(14);
  await expect(chatLink(page, "Hydrated chat")).toBeVisible();
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();
  await letTimePass(page, 500);
  expect(problems).toEqual([]);
});

test("coming back to a recent chat keeps its scroll position and draft", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "area-keep");
  await addSessionCookies(page.context(), session);
  const first = await seedChat(session.userId, "Kept long", "kept", 6);
  await seedChat(session.userId, "Kept other", "other");
  await page.goto(`/chat/${first}`);
  await expect(assistant(page).last()).toContainText("Answer about kept");

  await composer(page).fill("A draft for later");
  // Scrolled up by the user (the list stops following its end).
  const box = await viewport(page).boundingBox();
  await page.mouse.move((box?.x ?? 0) + 200, (box?.y ?? 0) + 200);
  for (let step = 0; step < 6; step++) {
    await page.mouse.wheel(0, -240);
    await letTimePass(page, 30);
  }
  await letTimePass(page, 500);
  const top = await viewport(page).evaluate((element) => element.scrollTop);
  expect(top).toBeGreaterThan(0);

  await chatLink(page, "Kept other").click();
  await expect(page.getByText("Answer about other")).toBeVisible();
  await chatLink(page, "Kept long").click();
  await expect(assistant(page).last()).toContainText("Answer about kept");
  await expect(composer(page)).toHaveValue("A draft for later");
  const back = await viewport(page).evaluate((element) => element.scrollTop);
  expect(Math.abs(back - top)).toBeLessThanOrEqual(2);
  expect(problems).toEqual([]);
});

test("a chat out of view does not mark itself read", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "area-unread");
  await addSessionCookies(page.context(), session);
  const first = await seedChat(session.userId, "Watched first", "first");
  await seedChat(session.userId, "Watched second", "second");
  await page.goto(`/chat/${first}`);
  await expect(assistant(page)).toContainText("Answer about first");
  const row = sidebar(page).locator(`[data-chat-id="${first}"]`);
  const unread = row.locator('[data-slot="chat-status"][data-status="unread"]');
  await expect(unread).toHaveCount(0);

  await chatLink(page, "Watched second").click();
  await expect(assistant(page)).toContainText("Answer about second");
  // Something new in the first chat (from another device): it is unread,
  // and stays so while its screen is kept out of view.
  await db.query(
    "update chat set last_message_at = now() + interval '1 second' where id = $1",
    [first],
  );
  await expect(unread).toHaveCount(1, { timeout: 15_000 });
  await letTimePass(page, 1500);
  await expect(unread).toHaveCount(1);

  await chatLink(page, "Watched first").click();
  await expect(unread).toHaveCount(0, { timeout: 10_000 });
});

test("an answer that ends out of view is not announced when its chat shows again", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "area-announce");
  await addSessionCookies(page.context(), session);
  const first = await seedChat(session.userId, "Asked here", "asked");
  await seedChat(session.userId, "Read meanwhile", "meanwhile");
  await page.goto(`/chat/${first}`);
  await expect(assistant(page).last()).toContainText("Answer about asked");
  const announced = page.locator('[aria-live="polite"][aria-atomic="true"]');
  const send = async (text: string) => {
    await composer(page).fill(text);
    await page
      .getByRole("button", { name: "Send message" })
      .filter({ visible: true })
      .click();
  };

  // On screen, the end of an answer is announced.
  await send("First question mock:long");
  await expect(announced).toHaveText("The answer is complete.", {
    timeout: 30_000,
  });

  // Out of view: it ends while another chat shows, and coming back to it
  // shows the answer without announcing it.
  await send("Second question mock:long");
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "streaming",
  );
  await chatLink(page, "Read meanwhile").click();
  await expect(page.getByText("Answer about meanwhile")).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await db.query<{ status: string }>(
            `select status from message where chat_id = $1 and role = 'assistant'
             order by created_at desc limit 1`,
            [first],
          )
        ).rows[0]?.status,
      { timeout: 30_000 },
    )
    .toBe("completed");
  // The tab's stream has ended too (it reads the run to its end, which
  // the server has finished sending).
  await letTimePass(page, 5000);
  await announced.evaluate((element) => {
    element.textContent = "";
  });
  await chatLink(page, "Asked here").click();
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "completed",
  );
  await letTimePass(page, 1000);
  await expect(announced).toHaveText("");
  expect(problems).toEqual([]);
});
