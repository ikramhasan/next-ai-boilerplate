import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { MAX_MEMORY_ENTRY_CHARS } from "../src/lib/memory/limits.ts";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Saved memories, in a real browser, against the mock model (AI_MOCK=true):
 *
 * - `mock:memory` saves (no approval: nothing from outside is in the chat)
 *   and the entry is on /settings/memory; a new chat's `mock:recall` shows
 *   it; an edit in place on the page reaches the next new chat;
 *   `mock:forget` removes it.
 * - Memory off: a new chat is told nothing, and `mock:memory` saves
 *   nothing (the tools are not offered).
 * - Delete removes a row at once, Undo brings it back; Delete all asks
 *   first and empties the page.
 * - `mock:remember-web` asks first (a web result is in the chat); a
 *   decline saves nothing. Approved, a later `mock:forget` in that chat
 *   asks too, and its card shows the entry's text from the server.
 * - The add field enforces the store's limits.
 * - The snapshot never shows in a user message.
 */

test.setTimeout(120_000);

const MOCK_MEMORY = "Prefers short answers with bullet points.";
const MOCK_WEB_MEMORY = "Is reading about durable workflows on Postgres.";

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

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

async function signedIn(
  page: Page,
  baseURL: string | undefined,
  label: string,
) {
  const session = await signIn(db, baseURL ?? "", label);
  await addSessionCookies(page.context(), session);
  return session;
}

/** The dev server's own warning about its CSS preloads on a lingering page. */
const DEV_PRELOAD = /was preloaded using link preload but not used/;

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !DEV_PRELOAD.test(message.text())
    ) {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const userBubbles = (page: Page) =>
  page.locator('[data-role="user"]').filter({ visible: true });
const approvalCard = (page: Page) =>
  page.locator('[data-slot="approval-request"]').filter({ visible: true });
const entries = (page: Page) => page.locator('[data-slot="memory-entry"]');
const entry = (page: Page, text: string) =>
  entries(page).filter({ hasText: text });
/** The latest toast saying `text` (earlier ones may still be stacked). */
const toastSaying = (page: Page, text: string) =>
  page.locator('[data-slot="toast-title"]', { hasText: text }).last();
const newMemory = (page: Page) =>
  page.getByRole("textbox", { name: "Add a memory" });
const addButton = (page: Page) =>
  page.getByRole("button", { name: "Add", exact: true });

async function answered(page: Page, timeout = 60_000) {
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    /^(completed|awaiting-approval|stopped|error)$/,
    { timeout },
  );
}

async function startChat(page: Page, text: string) {
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await answered(page);
}

async function send(page: Page, text: string) {
  const before = await assistant(page).count();
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(assistant(page)).toHaveCount(before + 1);
  await answered(page);
}

async function openMemoryPage(page: Page) {
  await page.goto("/settings/memory", { waitUntil: "networkidle" });
  await expect(page.getByRole("region", { name: "Memory" })).toBeVisible();
}

async function storedContents(userId: string): Promise<string[]> {
  const { rows } = await db.query<{ content: string }>(
    "select content from memory where user_id = $1 order by created_at, ref",
    [userId],
  );
  return rows.map((row) => row.content);
}

async function memoryEnabled(userId: string): Promise<boolean> {
  const { rows } = await db.query<{ memory_enabled: boolean }>(
    "select memory_enabled from user_setting where user_id = $1",
    [userId],
  );
  return rows[0]?.memory_enabled ?? true;
}

/**
 * Adds an entry with Enter: the field clears and the row is there. Retried:
 * a dev server may still be hydrating a page it just compiled, and adding
 * the same text twice keeps one entry.
 */
async function addByHand(page: Page, text: string) {
  await expect(async () => {
    await newMemory(page).fill(text);
    await newMemory(page).press("Enter");
    await expect(entry(page, text)).toHaveCount(1, { timeout: 2000 });
  }).toPass();
  await expect(newMemory(page)).toHaveValue("");
}

async function setSwitch(page: Page, userId: string, on: boolean) {
  const toggle = page.getByRole("switch", { name: "Memory" });
  if ((await toggle.isChecked()) !== on) {
    await toggle.click();
  }
  await expect(toggle).toBeChecked({ checked: on });
  await expect.poll(() => memoryEnabled(userId)).toBe(on);
}

test("save, recall, edit, recall again, forget", async ({ page, baseURL }) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "memory-flow");

  await startChat(page, "mock:memory");
  const saved = page.locator('[data-tool="saveMemory"]');
  await expect(saved).toContainText("Saved to memory");
  await expect(approvalCard(page)).toHaveCount(0);
  // One line, collapsed: the entry shows once it is opened.
  await expect(saved.getByText(MOCK_MEMORY)).toBeHidden();
  await saved.getByRole("button", { name: /Saved to memory/ }).click();
  await expect(saved).toContainText(MOCK_MEMORY);
  await expect(saved.getByRole("link", { name: "Manage" })).toHaveAttribute(
    "href",
    "/settings/memory",
  );
  expect(await storedContents(session.userId)).toEqual([MOCK_MEMORY]);

  await openMemoryPage(page);
  await expect(entries(page)).toHaveCount(1);
  await expect(entries(page).first()).toHaveText(MOCK_MEMORY);

  // A new chat reads it; the snapshot never shows in the user's message.
  await startChat(page, "mock:recall");
  await expect(assistant(page).last()).toContainText(MOCK_MEMORY);
  await expect(userBubbles(page).last().locator("[data-quotable]")).toHaveText(
    "mock:recall",
  );
  await expect(page.getByText("<saved_memories>").first()).toBeVisible();
  await expect(userBubbles(page).getByText("saved_memories")).toHaveCount(0);

  // An edit in place: Escape cancels, Enter saves; it reaches the next chat.
  await openMemoryPage(page);
  await entries(page).first().getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("textbox", { name: "Edit" });
  await expect(edit).toBeFocused();
  await edit.fill("Something else.");
  await edit.press("Escape");
  await expect(edit).toHaveCount(0);
  await expect(entries(page).first()).toHaveText(MOCK_MEMORY);

  await entries(page).first().getByRole("button", { name: "Edit" }).click();
  await edit.fill("Prefers very short answers.");
  await edit.press("Enter");
  await expect(edit).toHaveCount(0);
  await expect(entries(page).first()).toHaveText("Prefers very short answers.");
  await expect
    .poll(() => storedContents(session.userId))
    .toEqual(["Prefers very short answers."]);

  await startChat(page, "mock:recall");
  await expect(assistant(page).last()).toContainText(
    "Prefers very short answers.",
  );
  await expect(assistant(page).last()).not.toContainText(MOCK_MEMORY);

  // Forgetting, in a chat with nothing from outside, runs without asking.
  await startChat(page, "mock:forget");
  const forgot = page.locator('[data-tool="deleteMemory"]');
  await expect(forgot).toContainText("Removed from memory");
  await expect(approvalCard(page)).toHaveCount(0);
  expect(await storedContents(session.userId)).toEqual([]);

  await openMemoryPage(page);
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  await expect(entries(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("memory off: a new chat is told nothing and nothing is saved", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "memory-off");
  await openMemoryPage(page);
  await addByHand(page, "Lives in Dhaka.");
  await setSwitch(page, session.userId, false);
  // Off: the list stays, and so does adding.
  await openMemoryPage(page);
  await expect(page.getByRole("switch", { name: "Memory" })).not.toBeChecked();
  await expect(entry(page, "Lives in Dhaka.")).toHaveCount(1);
  await expect(newMemory(page)).toBeEnabled();

  await startChat(page, "mock:recall");
  await expect(assistant(page).last()).toContainText(
    "I have no saved memories",
  );
  await expect(assistant(page).last()).not.toContainText("Lives in Dhaka.");

  await startChat(page, "mock:memory");
  await expect(assistant(page).last()).toContainText("Memory is off");
  await expect(page.locator('[data-tool="saveMemory"]')).toHaveCount(0);
  expect(await storedContents(session.userId)).toEqual(["Lives in Dhaka."]);

  // On again: the next new chat reads it.
  await openMemoryPage(page);
  await setSwitch(page, session.userId, true);
  await startChat(page, "mock:recall");
  await expect(assistant(page).last()).toContainText("Lives in Dhaka.");
  expect(problems).toEqual([]);
});

test("delete with undo, and delete all after a confirmation", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "memory-delete");
  await openMemoryPage(page);
  await expect(
    page.getByRole("button", { name: "Delete all", exact: true }),
  ).toHaveCount(0);
  await addByHand(page, "One fact.");
  await addByHand(page, "Another fact.");
  await addByHand(page, "A third fact.");
  // Newest first.
  await expect(entries(page)).toHaveText([
    "A third fact.",
    "Another fact.",
    "One fact.",
  ]);

  // Delete: gone at once, no dialog; Undo puts the same text back.
  await entry(page, "One fact.")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(entry(page, "One fact.")).toHaveCount(0);
  const deleted = toastSaying(page, "Deleted");
  await expect(deleted).toBeVisible();
  await expect
    .poll(() => storedContents(session.userId))
    .toEqual(["Another fact.", "A third fact."]);
  await page
    .locator('[data-slot="toast"]', { has: deleted })
    .getByRole("button", { name: "Undo" })
    .click();
  await expect(entry(page, "One fact.")).toHaveCount(1);
  await expect
    .poll(() => storedContents(session.userId))
    .toEqual(["Another fact.", "A third fact.", "One fact."]);

  await entry(page, "Another fact.")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(entries(page)).toHaveCount(2);
  await expect
    .poll(() => storedContents(session.userId))
    .toEqual(["A third fact.", "One fact."]);

  // Delete all: a dialog first; Cancel keeps everything.
  await page.getByRole("button", { name: "Delete all", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Delete all memories?");
  await expect(dialog).toContainText(
    "Chats that already used them keep their copy.",
  );
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(entries(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Delete all", exact: true }).click();
  await dialog.getByRole("button", { name: "Delete all" }).click();
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  await expect.poll(() => storedContents(session.userId)).toEqual([]);
  await openMemoryPage(page);
  await expect(page.getByText("Nothing saved yet.")).toBeVisible();
  expect(problems).toEqual([]);
});

test("a save after a web search asks first; a decline saves nothing", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "memory-web");

  await startChat(page, "mock:remember-web");
  await expect(approvalCard(page)).toContainText("Save to memory?");
  await expect(approvalCard(page)).toContainText(MOCK_WEB_MEMORY);
  await approvalCard(page).getByRole("button", { name: "Decline" }).click();
  await answered(page);
  await expect(assistant(page).last()).toContainText("I won't save that");
  expect(await storedContents(session.userId)).toEqual([]);

  // Approved, it saves; forgetting it in the same chat asks too, and the
  // card shows the entry's text as the server has it.
  await startChat(page, "mock:remember-web");
  await approvalCard(page).getByRole("button", { name: "Save" }).click();
  await answered(page);
  await expect(assistant(page).last()).toContainText("I'll remember that");
  expect(await storedContents(session.userId)).toEqual([MOCK_WEB_MEMORY]);
  const savedRow = page
    .locator('[data-slot="tool-row"][data-tool="saveMemory"]')
    .last();
  await expect(savedRow.getByRole("button")).toHaveText("Saved to memory");
  await savedRow.getByRole("button").click();
  await expect(savedRow).toContainText(MOCK_WEB_MEMORY);
  await expect(savedRow.getByRole("link", { name: "Manage" })).toBeVisible();

  await send(page, "mock:forget");
  await expect(approvalCard(page)).toContainText("Remove from memory?");
  await expect(
    approvalCard(page).locator('[data-slot="memory-entry-preview"]'),
  ).toHaveText(MOCK_WEB_MEMORY);
  await approvalCard(page).getByRole("button", { name: "Remove" }).click();
  await answered(page);
  const removedRow = page
    .locator('[data-slot="tool-row"][data-tool="deleteMemory"]')
    .last();
  await expect(removedRow.getByRole("button")).toHaveText(
    "Removed from memory",
  );
  await removedRow.getByRole("button").click();
  await expect(removedRow).toContainText(MOCK_WEB_MEMORY);
  expect(await storedContents(session.userId)).toEqual([]);
  expect(problems).toEqual([]);
});

test("the add field enforces the limits", async ({ page, baseURL }) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "memory-limits");
  await openMemoryPage(page);

  // The Add button shows only once there is text.
  await expect(addButton(page)).toHaveCount(0);
  await newMemory(page).fill("   ");
  await expect(addButton(page)).toHaveCount(0);
  await newMemory(page).press("Enter");
  expect(await storedContents(session.userId)).toEqual([]);

  // The count shows only near the limit.
  await newMemory(page).fill("x".repeat(MAX_MEMORY_ENTRY_CHARS - 51));
  await expect(page.getByText(`/${MAX_MEMORY_ENTRY_CHARS}`)).toHaveCount(0);
  await newMemory(page).fill("x".repeat(MAX_MEMORY_ENTRY_CHARS + 1));
  await expect(page.getByText("501/500")).toBeVisible();
  await newMemory(page).press("Enter");
  await expect(
    page.getByText("Too long. Keep it under 500 characters."),
  ).toBeVisible();
  expect(await storedContents(session.userId)).toEqual([]);

  // Exactly the limit, with runs of spaces that collapse when stored.
  const longest = `${"y".repeat(MAX_MEMORY_ENTRY_CHARS - 2)}   z`;
  await newMemory(page).fill(longest);
  await addButton(page).click();
  await expect(newMemory(page)).toHaveValue("");
  await expect(entries(page)).toHaveCount(1);
  expect(await storedContents(session.userId)).toEqual([
    `${"y".repeat(MAX_MEMORY_ENTRY_CHARS - 2)} z`,
  ]);

  // Adding what is already saved just clears the field.
  await newMemory(page).fill(`${"y".repeat(MAX_MEMORY_ENTRY_CHARS - 2)} z`);
  await newMemory(page).press("Enter");
  await expect(newMemory(page)).toHaveValue("");
  await expect(entries(page)).toHaveCount(1);

  // 90 of 100 entries: almost full.
  await db.query(
    `insert into memory (user_id, ref, content, token_estimate)
     select $1, lpad(n::text, 6, '0'), 'Fact ' || n, 2
     from generate_series(1, 89) as n`,
    [session.userId],
  );
  await openMemoryPage(page);
  await expect(page.getByText("Memory is almost full.")).toBeVisible();
  await expect(newMemory(page)).toBeEnabled();

  // Full by count: adding is off and the page says what to do.
  await db.query(
    `insert into memory (user_id, ref, content, token_estimate)
     select $1, lpad(n::text, 6, '0'), 'Fact ' || n, 2
     from generate_series(90, 99) as n`,
    [session.userId],
  );
  await openMemoryPage(page);
  await expect(
    page.getByText("Memory is full. Delete something to add more."),
  ).toBeVisible();
  await expect(page.getByText("Memory is almost full.")).toHaveCount(0);
  await expect(newMemory(page)).toBeDisabled();
  await expect(addButton(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});
