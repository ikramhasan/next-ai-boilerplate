import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, letTimePass } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  type Session,
  signIn,
  signInAdmin,
} from "./chat-helpers.mts";

/*
 * The admin feedback page against the production build with the mock
 * model: a user rates an answer and writes a note in their chat; an admin
 * finds it on /admin/feedback (search, rating and note filters, the
 * user's page link and its chip), without the conversation, and with no
 * audit row for looking; clicking the row opens the chat at that answer,
 * marked, with the mark and the note (that view is recorded); everyone
 * else gets the ordinary 404.
 */

test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;
let owner: Session;
let outsider: Session;

const QUESTION = `Plan my week ${crypto.randomUUID().slice(0, 6)}`;
const NOTE = `The table was off by one row ${crypto.randomUUID().slice(0, 6)}`;
const seeded = { chatId: "", answerId: "" };

test.beforeAll(async ({ baseURL }) => {
  const base = baseURL ?? "";
  db = await database();
  admin = await signInAdmin(db, base, "feedback-admin");
  owner = await signIn(db, base, "feedback-owner");
  outsider = await signIn(db, base, "feedback-outsider");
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

async function chatViews() {
  const { rows } = await db.query<{ details: { chatId?: string } | null }>(
    "select details from admin_event where actor_user_id = $1 and action = 'chat.view' and target_user_id = $2",
    [admin.userId, owner.userId],
  );
  return rows;
}

async function storedFeedback(messageId: string) {
  const { rows } = await db.query<{ rating: string; comment: string | null }>(
    "select rating, comment from message_feedback where message_id = $1",
    [messageId],
  );
  return rows[0] ?? null;
}

test("a user's rating and note reach the admin, and the row opens the chat at that answer", async ({
  browser,
}) => {
  // The owner rates an answer down and writes a note.
  const ownerContext = await browser.newContext();
  await addCookies(ownerContext, owner);
  const chatPage = await ownerContext.newPage();
  const ownerProblems = watchConsole(chatPage);
  await chatPage.goto("/");
  const composer = chatPage.getByRole("textbox", { name: "Message" });
  await composer.fill(QUESTION);
  // The page has hydrated once Send lights up; Enter before that is lost.
  await expect(
    chatPage.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await composer.press("Enter");
  await expect(chatPage).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const answer = chatPage
    .locator('[data-role="assistant"]')
    .filter({ visible: true })
    .last();
  await expect(answer).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });
  seeded.chatId = chatPage.url().split("/").at(-1) ?? "";
  const { rows } = await db.query<{ id: string }>(
    "select id from message where chat_id = $1 and role = 'assistant' order by created_at desc limit 1",
    [seeded.chatId],
  );
  seeded.answerId = rows[0]?.id ?? "";
  await answer.locator('[data-rating="down"]').click();
  const dialog = chatPage.locator('[data-slot="feedback-dialog"]');
  await expect(dialog).toBeVisible();
  await dialog.getByRole("textbox", { name: "Your note" }).fill(NOTE);
  await dialog.getByRole("button", { name: "Send" }).click();
  await expect(dialog).toBeHidden();
  await expect
    .poll(() => storedFeedback(seeded.answerId))
    .toEqual({ rating: "down", comment: NOTE });
  expect(ownerProblems).toEqual([]);
  await ownerContext.close();

  // The admin finds it on the feedback page, from the navigation.
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto("/admin", ADMIN_READY);
  await page.getByRole("link", { name: "Feedback", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/feedback$/);
  await expect(
    page.getByRole("heading", { name: "Feedback", exact: true }),
  ).toBeVisible();

  // Search by the owner's email (debounced into `?q=`).
  await page
    .getByRole("searchbox", { name: "Search by name or email" })
    .fill(owner.email);
  await expect(page).toHaveURL(/[?&]q=/);
  const rows$ = page.getByTestId("admin-feedback-row");
  await expect(rows$).toHaveCount(1);
  const row = rows$.first();
  await expect(row).toContainText(NOTE);
  await expect(row).toContainText(owner.email);
  await expect(row).toContainText("Disliked");
  // Only the rating and the note: not the conversation.
  await expect(page.getByText(QUESTION)).toHaveCount(0);

  // The rating and note filters, kept in the URL.
  await page.getByRole("button", { name: /^Liked/ }).click();
  await expect(page).toHaveURL(/[?&]rating=up/);
  await expect(rows$).toHaveCount(0);
  await expect(page.getByText("No ratings match")).toBeVisible();
  await page.getByRole("button", { name: /^Disliked/ }).click();
  await expect(page).toHaveURL(/[?&]rating=down/);
  await expect(rows$).toHaveCount(1);
  await page.getByRole("button", { name: "With a note" }).click();
  await expect(page).toHaveURL(/[?&]note=1/);
  await expect(rows$).toHaveCount(1);
  // Back and forward follow the URL.
  await page.goBack();
  await expect(page).not.toHaveURL(/[?&]note=1/);
  await page.goForward();
  await expect(page).toHaveURL(/[?&]note=1/);
  await expect(rows$).toHaveCount(1);

  // Looking at feedback is not recorded; hovering the row does not open it.
  await row.hover();
  await letTimePass(page, 500);
  expect(await chatViews()).toEqual([]);

  // The row opens the chat at that answer: marked, with the mark and note.
  await row.click();
  await expect(page).toHaveURL(
    new RegExp(
      `/admin/users/${owner.userId}/chats/${seeded.chatId}\\?message=${seeded.answerId}$`,
    ),
  );
  const marked = page.locator(`#message-${seeded.answerId}`);
  await expect(marked).toHaveAttribute("data-marked", "true");
  await expect(marked).toBeInViewport();
  await expect(
    marked.locator('[data-slot="message-feedback-mark"][data-rating="down"]'),
  ).toBeVisible();
  const note = marked.locator('[data-slot="admin-feedback-note"]');
  await expect(note).toContainText(NOTE);
  await expect(note).toContainText("The user’s note on this answer");
  // The title repeats the question in the heading and the breadcrumb.
  await expect(
    page.getByRole("list", { name: "Conversation" }).getByText(QUESTION),
  ).toBeVisible();
  expect(await chatViews()).toEqual([{ details: { chatId: seeded.chatId } }]);

  // From the user's page: their count, then the list narrowed to them.
  await page.goto(`/admin/users/${owner.userId}`, ADMIN_READY);
  const link = page.getByTestId("admin-user-feedback-link");
  await expect(link).toContainText("Feedback");
  await expect(link).toContainText("0 liked, 1 disliked");
  await link.click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/feedback\\?user=${owner.userId}$`),
  );
  await expect(rows$).toHaveCount(1);
  await expect(rows$.first()).toContainText(NOTE);
  const remove = page.getByRole("button", { name: "Show every account" });
  await expect(remove).toBeVisible();
  await remove.click();
  await expect(page).not.toHaveURL(/[?&]user=/);
  await expect(remove).toHaveCount(0);

  expect(problems).toEqual([]);
  await context.close();
});

test("everyone else gets the ordinary 404", async ({ baseURL }) => {
  const base = baseURL ?? "";
  for (const cookie of [undefined, outsider.cookie, owner.cookie]) {
    for (const path of [
      "/admin/feedback",
      "/admin/feedback?rating=down&note=1",
      `/admin/feedback?user=${owner.userId}`,
    ]) {
      const response = await fetch(`${base}${path}`, {
        headers: cookie ? { cookie } : {},
        redirect: "manual",
      });
      expect(
        response.status,
        `${path} (${cookie ? "signed in" : "anonymous"})`,
      ).toBe(404);
      const body = await response.text();
      expect(body).not.toContain(NOTE);
      expect(body).not.toContain("Thumbs up and down on answers");
    }
  }
});
