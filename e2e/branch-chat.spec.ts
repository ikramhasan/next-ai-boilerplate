import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Branching off a chat in a real browser against the production build with
 * the mock model: from an answer to a new chat that goes its own way, the
 * line that leads back, a branch of a branch, a deleted original, and a
 * request that fails. What was stored and charged is checked in the
 * database.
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
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

/** A chat of `turns` finished turns ("Question 1", "Answer 1", …). */
async function seedChat(session: Session, title: string, turns = 2) {
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort, last_read_at)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium', now() + interval '1 minute')`,
    [chatId, session.userId, title],
  );
  let parent: string | null = null;
  const answers: string[] = [];
  for (let turn = 1; turn <= turns; turn++) {
    for (const role of ["user", "assistant"]) {
      const id = crypto.randomUUID();
      const answer = role === "assistant";
      await db.query(
        `insert into message (id, chat_id, parent_id, role, parts, metadata, status)
         values ($1, $2, $3, $4, $5, $6, 'completed')`,
        [
          id,
          chatId,
          parent,
          role,
          JSON.stringify([
            {
              type: "text",
              text: `${answer ? "Answer" : "Question"} ${turn} of ${title}`,
            },
          ]),
          answer
            ? JSON.stringify({
                status: "completed",
                usage: { creditMicros: 1_500_000 },
              })
            : null,
        ],
      );
      parent = id;
      if (answer) {
        answers.push(id);
      }
    }
  }
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    parent,
    chatId,
  ]);
  return { chatId, answers };
}

async function signedIn(page: Page, baseURL: string | undefined) {
  const session = await signIn(db, baseURL ?? "", "branch");
  await addCookies(page.context(), session);
  return session;
}

const answers = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const branchButton = (page: Page, answer: number) =>
  answers(page).nth(answer).getByRole("button", { name: "Branch in new chat" });
const origin = (page: Page) =>
  page.locator('[data-notice="branched"]').filter({ visible: true });
const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Conversations" });
const chatIdOf = (page: Page) => page.url().split("/").at(-1) ?? "";

async function chargesOf(session: Session): Promise<number> {
  const { rows } = await db.query<{ count: number }>(
    "select count(*)::int as count from charge where user_id = $1",
    [session.userId],
  );
  return rows[0]?.count ?? 0;
}

/** Branch off at an answer and wait for the new chat. */
async function branchAt(page: Page, answer: number, title: string) {
  const from = page.url();
  await branchButton(page, answer).click();
  await expect(page).not.toHaveURL(from);
  await expect(page.locator('[data-slot="chat-title"]:visible')).toHaveText(
    title,
  );
}

test("branches off an earlier answer into a chat of its own", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL);
  const source = await seedChat(session, "Lisbon");
  await page.goto(`/chat/${source.chatId}`, { waitUntil: "networkidle" });
  await expect(answers(page)).toHaveCount(2);
  await expect(origin(page)).toHaveCount(0);

  await branchAt(page, 0, "Branch · Lisbon");
  await expect(answers(page)).toHaveCount(1);
  await expect(answers(page)).toContainText("Answer 1 of Lisbon");
  await expect(origin(page)).toHaveText("Branched from Lisbon");
  await expect(
    sidebar(page).getByRole("link", { name: "Branch · Lisbon" }),
  ).toBeVisible();
  // The copy cost nothing, and does not claim otherwise.
  expect(await chargesOf(session)).toBe(0);
  await expect(answers(page).getByText(/credits/)).toHaveCount(0);

  // It goes on by itself; the line stays where it left the original.
  const branchId = chatIdOf(page);
  await page.getByRole("textbox", { name: "Message" }).fill("And then?");
  await page.keyboard.press("Enter");
  await expect(answers(page)).toHaveCount(2);
  await expect(answers(page).last()).toHaveAttribute(
    "data-status",
    "completed",
    { timeout: 60_000 },
  );
  await expect(origin(page)).toHaveCount(1);
  await page.reload();
  await expect(answers(page)).toHaveCount(2);
  await expect(origin(page)).toHaveText("Branched from Lisbon");
  const { rows } = await db.query<{ chat_id: string; count: number }>(
    `select chat_id, count(*)::int as count from message
     where chat_id = any($1) group by chat_id`,
    [[source.chatId, branchId]],
  );
  expect(
    Object.fromEntries(rows.map((row) => [row.chat_id, row.count])),
  ).toEqual({ [source.chatId]: 4, [branchId]: 4 });

  // Back to the very answer it came from.
  await origin(page).getByRole("link", { name: "Lisbon" }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${source.chatId}`));
  await expect(
    page.locator(`[data-message-id="${source.answers[0]}"]`),
  ).toHaveAttribute("data-search-focus", "true");
  await expect(answers(page)).toHaveCount(2);
  expect(problems).toEqual([]);
});

test("the link finds the answer after the original moved to another version", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL);
  const source = await seedChat(session, "Evora", 1);
  await page.goto(`/chat/${source.chatId}`, { waitUntil: "networkidle" });
  await branchAt(page, 0, "Branch · Evora");
  await sidebar(page).getByRole("link", { name: "Evora", exact: true }).click();
  await expect(origin(page)).toHaveCount(0);
  await answers(page).getByRole("button", { name: "Regenerate" }).click();
  await expect(answers(page)).not.toContainText("Answer 1 of Evora");
  await expect(answers(page)).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });

  await sidebar(page).getByRole("link", { name: "Branch · Evora" }).click();
  await origin(page).getByRole("link", { name: "Evora" }).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${source.chatId}`));
  await expect(
    page.locator(`[data-message-id="${source.answers[0]}"]`),
  ).toHaveAttribute("data-search-focus", "true");
  await expect(answers(page)).toContainText("Answer 1 of Evora");
  expect(problems).toEqual([]);
});

test("a branch of a branch, a rename and a deleted original", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL);
  const source = await seedChat(session, "Porto", 1);
  await page.goto(`/chat/${source.chatId}`, { waitUntil: "networkidle" });
  await branchAt(page, 0, "Branch · Porto");
  const first = chatIdOf(page);
  await branchAt(page, 0, "Branch 2 · Porto");
  await expect(origin(page)).toHaveText("Branched from Branch · Porto");

  // The line shows the title as it is now, then that the chat is gone.
  await db.query("update chat set title = 'Port wine' where id = $1", [first]);
  await expect(origin(page)).toHaveText("Branched from Port wine", {
    timeout: 30_000,
  });
  await db.query("delete from chat where id = $1", [first]);
  await expect(origin(page)).toHaveText("Branched from a deleted chat", {
    timeout: 30_000,
  });
  await expect(answers(page)).toContainText("Answer 1 of Porto");
  await page.reload();
  await expect(origin(page)).toHaveText("Branched from a deleted chat");
  expect(problems).toEqual([]);
});

test("a branch that could not be made says so and stays put", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL);
  const source = await seedChat(session, "Faro", 1);
  await page.route("**/api/chats/*/branch", (route) => route.abort());
  await page.goto(`/chat/${source.chatId}`, { waitUntil: "networkidle" });
  await branchButton(page, 0).click();
  await expect(
    page.getByText("Couldn't create the branch. Try again."),
  ).toBeVisible();
  await expect(branchButton(page, 0)).toBeEnabled();
  await expect(page).toHaveURL(new RegExp(`/chat/${source.chatId}$`));
});

test("only the owner can branch off, only from this site", async ({
  page,
  baseURL,
}) => {
  const owner = await signedIn(page, baseURL);
  const stranger = await signIn(db, baseURL ?? "", "branch-stranger");
  const source = await seedChat(owner, "Braga", 1);
  const branch = (cookie: string, origin: string, body: unknown) =>
    fetch(`${baseURL}/api/chats/${source.chatId}/branch`, {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify(body),
    }).then((response) => response.status);
  const body = { messageId: source.answers[0] };
  const site = baseURL ?? "";
  expect(await branch(stranger.cookie, site, body)).toBe(404);
  expect(await branch("", site, body)).toBe(401);
  expect(await branch(owner.cookie, "https://evil.example", body)).toBe(403);
  expect(await branch(owner.cookie, site, { messageId: "x" })).toBe(400);
  expect(await branch(owner.cookie, site, body)).toBe(201);
});
