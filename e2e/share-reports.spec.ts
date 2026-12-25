import { type Browser, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  ChatClient,
  database,
  type Session,
  signIn,
  signInAdmin,
  turnstileFrameNotLoaded,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Reporting a public link and an admin's decision, end to end: a visitor
 * who is not signed in reports it; an admin finds it, opens the chat in the
 * audited view and takes the link down; it is closed at once and the owner
 * is told, without a word about a report.
 */

test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;
let owner: Session;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "reports-admin");
  owner = await signIn(db, baseURL ?? "", "reports-owner");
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

/** A public chat of the owner; its chat and share ids. */
async function publicChat(text: string) {
  const chatId = crypto.randomUUID();
  const turn = await new ChatClient(owner).send(chatId, text);
  expect(turn.status).toBe(200);
  await waitForIdle(db, chatId);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id, is_public)
     select id, user_id, selected_leaf_id, true from chat where id = $1
     returning id`,
    [chatId],
  );
  return { chatId, shareId: rows[0]?.id ?? "" };
}

async function pageFor(browser: Browser, session: Session) {
  const context = await browser.newContext();
  await addCookies(context, session);
  return context.newPage();
}

test("a visitor reports a link, an admin takes it down, the owner is told", async ({
  browser,
}) => {
  const tag = crypto.randomUUID().slice(0, 8);
  const { chatId, shareId } = await publicChat(`Shady offer ${tag}`);
  const note = `They asked for my card ${tag}`;

  const visitor = await browser.newPage();
  const visitorProblems = watchConsole(visitor);
  await visitor.goto(`/share/${shareId}`, ADMIN_READY);
  await visitor.getByRole("button", { name: "Report" }).click();
  const dialog = visitor.getByRole("dialog", { name: "Report this chat" });
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByText("Choose a reason.")).toBeVisible();
  await dialog.getByRole("radio", { name: "Scam or malware" }).click();
  await dialog.getByLabel("Details (optional)").fill(note);
  await expect(dialog.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(
    visitor.getByRole("dialog", { name: "Report sent" }),
  ).toBeVisible();

  // The owner cannot report their own, and sees nothing of it.
  const ownerPage = await pageFor(browser, owner);
  const ownerProblems = watchConsole(ownerPage);
  await ownerPage.goto(`/share/${shareId}`, ADMIN_READY);
  await expect(ownerPage.getByText(/^Shared by you/)).toBeVisible();
  await expect(ownerPage.getByRole("button", { name: "Report" })).toHaveCount(
    0,
  );

  const adminPage = await pageFor(browser, admin);
  const adminProblems = watchConsole(adminPage);
  await adminPage.goto("/admin/reports?pageSize=100", ADMIN_READY);
  const entry = adminPage.locator(`[data-chat="${chatId}"]`);
  await expect(entry).toContainText(owner.email);
  await expect(entry).toContainText("Scam or malware");
  await expect(entry).toContainText(note);
  // The conversation is not here: it is read in the audited view.
  await expect(adminPage.locator("main")).not.toContainText(
    `Shady offer ${tag}`,
  );
  const views = async () =>
    (
      await db.query(
        "select 1 from admin_event where action = 'chat.view' and details ->> 'chatId' = $1",
        [chatId],
      )
    ).rowCount;
  expect(await views()).toBe(0);
  await entry.getByRole("link", { name: "Open chat" }).click();
  await expect(
    adminPage.getByText(`Shady offer ${tag}`).filter({ visible: true }).first(),
  ).toBeVisible();
  expect(await views()).toBe(1);

  await adminPage.goto("/admin/reports?pageSize=100", ADMIN_READY);
  await entry.getByRole("button", { name: "Take down" }).click();
  await adminPage
    .getByRole("dialog", { name: "Take down this link?" })
    .getByRole("button", { name: "Take down" })
    .click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText("Link taken down", { exact: true }),
  );
  await expect(entry).toHaveCount(0);

  await visitor.goto(`/share/${shareId}`);
  await expect(visitor).toHaveURL(/\/sign-in\?next=/);
  await ownerPage.goto(`/share/${shareId}`);
  await expect(
    ownerPage.getByRole("heading", { name: "This chat isn't available" }),
  ).toBeVisible();

  await ownerPage.goto("/shared/by-me", ADMIN_READY);
  const mine = ownerPage.locator(`[data-share="${shareId}"]`);
  await expect(mine).toContainText("Removed by our team");
  await expect(mine.getByRole("button")).toHaveCount(0);
  await mine.getByRole("link").click();
  await expect(ownerPage).toHaveURL(new RegExp(`/chat/${chatId}$`));
  await ownerPage
    .locator(`[data-chat-id="${chatId}"]`)
    .filter({ visible: true })
    .getByRole("button", { name: /^Options for / })
    .click();
  await ownerPage.getByRole("menuitem", { name: /^Share/ }).click();
  const share = ownerPage.getByRole("dialog", { name: /^Share “/ });
  await expect(share).toContainText("Our team removed this link");
  await expect(share.getByRole("textbox")).toHaveCount(0);
  await expect(share).not.toContainText(/report/i);

  // Undone: the same link.
  await adminPage.goto(
    "/admin/reports?status=removed&pageSize=100",
    ADMIN_READY,
  );
  await entry.getByRole("button", { name: "Restore" }).click();
  await adminPage
    .getByRole("dialog", { name: "Restore this link?" })
    .getByRole("button", { name: "Restore" })
    .click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText("Link restored", { exact: true }),
  );
  await visitor.goto(`/share/${shareId}`);
  await expect(
    visitor.getByRole("list", { name: "Conversation" }),
  ).toContainText(`Shady offer ${tag}`);

  expect(visitorProblems).toEqual([]);
  expect(ownerProblems).toEqual([]);
  expect(adminProblems).toEqual([]);
});
