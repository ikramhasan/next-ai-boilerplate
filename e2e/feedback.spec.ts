import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Rating answers in a real browser against the production build with the
 * mock model: thumbs up or down, the optional note, a reload, switching and
 * clearing, a rating per version, and a rating aimed at someone else's
 * answer. What was stored is checked in the database.
 *
 * The note dialog is modal: while it is open the page behind it is hidden
 * from the accessibility tree, so the thumbs are found by `data-rating`.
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

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const thumb = (page: Page, rating: "up" | "down") =>
  assistant(page).last().locator(`[data-rating="${rating}"]`);
const noteDialog = (page: Page) =>
  page.locator('[data-slot="feedback-dialog"]');

/**
 * `goto` options for a page whose composer is used at once: wait for the
 * network to settle (React's handlers attached), or text typed before
 * hydration is dropped (the dev server is slow to hydrate).
 */
const HYDRATED = { waitUntil: "networkidle" } as const;

async function startChat(page: Page, text: string): Promise<string> {
  await page.goto("/", HYDRATED);
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await answered(page);
  return page.url().split("/").at(-1) ?? "";
}

async function answered(page: Page) {
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "completed",
    { timeout: 60_000 },
  );
}

async function latestAnswerId(chatId: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `select id from message where chat_id = $1 and role = 'assistant'
     order by created_at desc limit 1`,
    [chatId],
  );
  const id = rows[0]?.id;
  if (!id) {
    throw new Error(`No answer in ${chatId}`);
  }
  return id;
}

async function storedFeedback(messageId: string) {
  const { rows } = await db.query<{ rating: string; comment: string | null }>(
    "select rating, comment from message_feedback where message_id = $1",
    [messageId],
  );
  return rows[0] ?? null;
}

test("rate, add a note, reload, switch and clear", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "feedback");
  // Rated the moment the footer shows: the server may not have saved the
  // answer as finished yet, and the user must not see an error for it.
  await page.goto("/", HYDRATED);
  await composer(page).fill("Rate me");
  await composer(page).press("Enter");
  await expect(thumb(page, "up")).toBeVisible({ timeout: 60_000 });
  await thumb(page, "up").click();
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "true");
  await expect(noteDialog(page)).toBeVisible();
  await expect(
    noteDialog(page).getByRole("heading", { name: "What did you like?" }),
  ).toBeVisible();
  const chatId = page.url().split("/").at(-1) ?? "";
  const answerId = await latestAnswerId(chatId);

  await noteDialog(page)
    .getByRole("textbox", { name: "Your note" })
    .fill("  Clear and to the point  ");
  await noteDialog(page).getByRole("button", { name: "Send" }).click();
  await expect(noteDialog(page)).toBeHidden();
  await expect(page.getByText("Thanks for the feedback")).toBeVisible();
  await expect
    .poll(() => storedFeedback(answerId))
    .toEqual({ rating: "up", comment: "Clear and to the point" });
  await expect(page.getByText("Your rating wasn't saved")).toHaveCount(0);

  // The rating survives a reload.
  await page.reload();
  await answered(page);
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "true");
  await expect(thumb(page, "down")).toHaveAttribute("aria-pressed", "false");

  // Switching asks again, with the other wording, and drops the old note.
  await thumb(page, "down").click();
  await expect(thumb(page, "down")).toHaveAttribute("aria-pressed", "true");
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "false");
  await expect(
    noteDialog(page).getByRole("heading", { name: "What went wrong?" }),
  ).toBeVisible();
  await expect(
    noteDialog(page).getByRole("textbox", { name: "Your note" }),
  ).toHaveValue("");
  await noteDialog(page).getByRole("button", { name: "Skip" }).click();
  await expect(noteDialog(page)).toBeHidden();
  await expect
    .poll(() => storedFeedback(answerId))
    .toEqual({ rating: "down", comment: null });

  // Escape closes the dialog and keeps the rating.
  await thumb(page, "up").click();
  await expect(noteDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(noteDialog(page)).toBeHidden();
  await expect
    .poll(() => storedFeedback(answerId))
    .toEqual({ rating: "up", comment: null });

  // Pressing the chosen thumb again clears the rating, with no dialog.
  await thumb(page, "up").click();
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => storedFeedback(answerId)).toBeNull();
  await expect(noteDialog(page)).toBeHidden();

  await page.reload();
  await answered(page);
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "false");
  await expect(thumb(page, "down")).toHaveAttribute("aria-pressed", "false");

  // The stored answer is untouched: feedback lives in its own table.
  const { rows } = await db.query<{ metadata: unknown }>(
    "select metadata from message where id = $1",
    [answerId],
  );
  expect(JSON.stringify(rows[0]?.metadata ?? {})).not.toContain("rating");
  expect(problems).toEqual([]);
});

test("each version of an answer has its own rating", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "feedback-branch");
  const chatId = await startChat(page, "Say hi");
  const first = await latestAnswerId(chatId);
  await thumb(page, "up").click();
  await noteDialog(page).getByRole("button", { name: "Skip" }).click();
  await expect.poll(() => storedFeedback(first)).not.toBeNull();

  await page.getByRole("button", { name: "Regenerate" }).click();
  await answered(page);
  const versions = page.getByRole("group", { name: "Response version" });
  await expect(versions).toContainText("2/2", { timeout: 15_000 });
  const second = await latestAnswerId(chatId);
  expect(second).not.toBe(first);
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "false");
  await thumb(page, "down").click();
  await noteDialog(page)
    .getByRole("textbox", { name: "Your note" })
    .fill("Worse than the first");
  await noteDialog(page).getByRole("button", { name: "Send" }).click();
  await expect(noteDialog(page)).toBeHidden();
  await expect
    .poll(() => storedFeedback(second))
    .toEqual({ rating: "down", comment: "Worse than the first" });

  await versions.getByRole("button", { name: "Previous version" }).click();
  await expect(versions).toContainText("1/2");
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "true");
  expect(await storedFeedback(first)).toEqual({ rating: "up", comment: null });
});

test("a rating aimed at someone else's answer is refused", async ({
  page,
  baseURL,
}) => {
  // Alice's chat, rated by nobody.
  const alicePage = await page.context().browser()?.newPage();
  if (!alicePage) {
    throw new Error("no browser");
  }
  await signedIn(alicePage, baseURL, "feedback-alice");
  const aliceChat = await startChat(alicePage, "Alice asks");
  const aliceAnswer = await latestAnswerId(aliceChat);
  await alicePage.close();

  // Bob rates his own answer, but the request is rewritten to name Alice's.
  await signedIn(page, baseURL, "feedback-bob");
  const bobChat = await startChat(page, "Bob asks");
  const bobAnswer = await latestAnswerId(bobChat);
  await page.route(`**/chat/${bobChat}`, async (route) => {
    const request = route.request();
    const body = request.postData();
    if (request.method() === "POST" && body?.includes(bobAnswer)) {
      await route.continue({
        postData: body.replaceAll(bobAnswer, aliceAnswer),
      });
      return;
    }
    await route.continue();
  });
  await thumb(page, "up").click();
  await expect(page.getByText("Your rating wasn't saved")).toBeVisible();
  await expect(page.getByText("This answer can't be rated.")).toBeVisible();
  // The thumb goes back and the dialog closes.
  await expect(thumb(page, "up")).toHaveAttribute("aria-pressed", "false");
  await expect(noteDialog(page)).toBeHidden();
  expect(await storedFeedback(aliceAnswer)).toBeNull();
  expect(await storedFeedback(bobAnswer)).toBeNull();
});

test("the thumbs and the note dialog speak Bengali", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "feedback-bn");
  // The account's language and this browser's choice (else `LocaleSync`
  // would switch the page back to the account's English).
  await db.query(`update "user" set locale = 'bn' where id = $1`, [
    session.userId,
  ]);
  await page
    .context()
    .addCookies([{ name: "app_locale", value: "bn", url: session.baseURL }]);
  await page.goto("/", HYDRATED);
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  const message = page.getByRole("textbox", { name: "বার্তা" });
  await message.fill("Rate me");
  await message.press("Enter");
  await answered(page);

  await expect(thumb(page, "up")).toHaveAccessibleName("ভালো উত্তর");
  await expect(thumb(page, "down")).toHaveAccessibleName("খারাপ উত্তর");
  await thumb(page, "down").click();
  await expect(
    noteDialog(page).getByRole("heading", { name: "কী ভুল হয়েছে?" }),
  ).toBeVisible();
  // The counter near the limit, in Bengali digits.
  await noteDialog(page)
    .getByRole("textbox", { name: "আপনার নোট" })
    .fill("ক".repeat(1800));
  await expect(noteDialog(page).getByText("১,৮০০ / ২,০০০")).toBeVisible();
  await noteDialog(page).getByRole("button", { name: "পাঠান" }).click();
  await expect(noteDialog(page)).toBeHidden();
  await expect(page.getByText("মতামতের জন্য ধন্যবাদ")).toBeVisible();
  expect(problems).toEqual([]);
});
