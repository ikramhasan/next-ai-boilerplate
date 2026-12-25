import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  ChatClient,
  database,
  signIn,
  signInAdmin,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * The app switches, end to end. They change the app for everyone, so this
 * file runs alone, after every other test (its own Playwright project,
 * see playwright.config.ts), one test at a time, and always switches back.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "switches");
});

test.afterAll(async () => {
  // Whatever happened, the app is open again.
  await db.query(
    "update app_setting set signups_enabled = true, chat_enabled = true, referrals_enabled = true, public_links_enabled = true",
  );
  await db.end();
});

/** Flip a switch on the settings page: confirm, password, toast. */
async function flip(
  page: Page,
  name: "Sign-ups" | "Chat" | "Public links" | "Referrals",
  confirm: string,
  done: string,
) {
  await page.goto("/admin/settings", ADMIN_READY);
  await page.getByRole("switch", { name }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: confirm, exact: true })
    .click();
  await passSudo(page, admin.password, page.getByText(done, { exact: true }));
}

test("closed sign-ups show the waitlist and refuse, then open again", async ({
  browser,
  baseURL,
}) => {
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  await flip(adminPage, "Sign-ups", "Close sign-ups", "Sign-ups are closed");
  try {
    const visitor = await browser.newPage();
    await visitor.goto("/sign-up");
    await expect(visitor.getByTestId("waitlist")).toBeVisible();
    const form = new FormData();
    form.set("name", "Too Late");
    form.set(
      "email",
      `e2e-closed-${crypto.randomUUID().slice(0, 8)}@example.com`,
    );
    form.set("password", `e2e ${crypto.randomUUID()} pass`);
    form.set("captcha", "XXXX.DUMMY.TOKEN.XXXX");
    const response = await fetch(`${baseURL}/api/sign-up`, {
      method: "POST",
      body: form,
      headers: { origin: baseURL ?? "" },
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: "signups_closed",
      message: expect.stringMatching(/Sign-ups are closed/),
    });
    await visitor.close();
  } finally {
    await flip(adminPage, "Sign-ups", "Open sign-ups", "Sign-ups are open");
  }
  const visitor = await browser.newPage();
  await visitor.goto("/sign-up");
  await expect(
    visitor.getByRole("button", { name: /Create account/ }),
  ).toBeVisible();
  await expect(visitor.getByTestId("waitlist")).toHaveCount(0);
  await adminContext.close();
});

test("paused chat refuses new turns for everyone, then resumes", async ({
  browser,
  baseURL,
}) => {
  const user = await signIn(db, baseURL ?? "", "paused");
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  await flip(adminPage, "Chat", "Pause chat", "Chat is paused for everyone");
  try {
    const userContext = await browser.newContext();
    await addCookies(userContext, user);
    const page = await userContext.newPage();
    await page.goto("/");
    await page.getByRole("textbox", { name: "Message" }).fill("Anyone there?");
    // The page has hydrated once Send lights up; Enter before that is lost.
    await expect(
      page.getByRole("button", { name: "Send message" }),
    ).toBeEnabled();
    await page.getByRole("textbox", { name: "Message" }).press("Enter");
    await expect(
      page.locator('[data-slot="chat-error"]').filter({ visible: true }),
    ).toHaveAttribute("data-kind", "paused");
    await userContext.close();
    // Admins too.
    const response = await fetch(`${baseURL}/api/chat`, {
      method: "POST",
      headers: {
        cookie: admin.cookie,
        origin: baseURL ?? "",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        id: crypto.randomUUID(),
        trigger: "submit-message",
        message: {
          id: crypto.randomUUID(),
          role: "user",
          parts: [{ type: "text", text: "Me neither?" }],
        },
      }),
    });
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      error: { code: "chat-paused", kind: "paused" },
    });
  } finally {
    await flip(adminPage, "Chat", "Resume chat", "Chat is running again");
  }
  const { rows } = await db.query<{ action: string }>(
    "select action from admin_event where actor_user_id = $1 order by created_at",
    [admin.userId],
  );
  expect(rows.map((row) => row.action)).toEqual([
    "settings.signups_enabled",
    "settings.signups_enabled",
    "settings.chat_enabled",
    "settings.chat_enabled",
  ]);
  await adminContext.close();
});

test("referrals off hides the page and kills links, then come back", async ({
  browser,
  baseURL,
}) => {
  const user = await signIn(db, baseURL ?? "", "referrals-off");
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  const context = await browser.newContext();
  await addCookies(context, user);
  const page = await context.newPage();
  await page.goto("/referrals", ADMIN_READY);
  const link = await page.getByLabel("Your link").inputValue();
  const path = `/i/${link.split("/i/")[1]}`;
  const visitor = await browser.newPage();
  await visitor.goto(path);
  await expect(visitor.getByText(/invited you/)).toBeVisible();
  await flip(adminPage, "Referrals", "Turn off", "Referrals are off");
  try {
    await visitor.goto(path);
    await expect(visitor).toHaveURL(/\/sign-up$/);
    await expect(
      visitor.getByRole("button", { name: "Have an invite code?" }),
    ).toHaveCount(0);
    await page.goto("/referrals");
    await expect(page.getByText("Page not found")).toBeVisible();
  } finally {
    await flip(adminPage, "Referrals", "Turn on", "Referrals are on");
  }
  await page.goto("/referrals", ADMIN_READY);
  await expect(page.getByLabel("Your link")).toBeVisible();
  await visitor.close();
  await context.close();
  await adminContext.close();
});

test("public links off close them for anyone not invited, then the same links open again", async ({
  browser,
  baseURL,
}) => {
  const owner = await signIn(db, baseURL ?? "", "links-off");
  const chatId = crypto.randomUUID();
  const turn = await new ChatClient(owner).send(chatId, "Out in the open");
  expect(turn.status).toBe(200);
  await waitForIdle(db, chatId);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id, is_public)
     select id, user_id, selected_leaf_id, true from chat where id = $1
     returning id`,
    [chatId],
  );
  const path = `/share/${rows[0]?.id}`;
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  const ownerContext = await browser.newContext();
  await addCookies(ownerContext, owner);
  const page = await ownerContext.newPage();
  const visitor = await browser.newPage();
  const shown = visitor.getByRole("list", { name: "Conversation" });
  await visitor.goto(path);
  await expect(shown).toContainText("Out in the open");

  await flip(adminPage, "Public links", "Turn off", "Public links are off");
  try {
    await visitor.goto(path);
    await expect(visitor).toHaveURL(/\/sign-in\?next=/);
    await page.goto("/shared/by-me");
    await expect(
      page.getByText("Anyone with the link (turned off)"),
    ).toBeVisible();

    // The share dialog says so, and offers only the way back to invited.
    await page.goto(`/chat/${chatId}`, ADMIN_READY);
    await page
      .locator(`[data-chat-id="${chatId}"]`)
      .getByRole("button", { name: /^Options for / })
      .click();
    await page.getByRole("menuitem", { name: /^Share/ }).click();
    const access = page.getByRole("combobox", {
      name: "Who can open the link",
    });
    await expect(access).toContainText("Anyone with the link (turned off)");
    await access.click();
    await expect(
      page.getByRole("option", { name: "Anyone with the link (turned off)" }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      page.getByRole("option", { name: "Only invited people" }),
    ).not.toHaveAttribute("aria-disabled", "true");
  } finally {
    await flip(adminPage, "Public links", "Turn on", "Public links are on");
  }
  await visitor.goto(path);
  await expect(shown).toContainText("Out in the open");
  await visitor.close();
  await ownerContext.close();
  await adminContext.close();
});
