import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import sharp from "sharp";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  ChatClient,
  database,
  grantAdmin,
  resetSignInLimits,
  type Session,
  signIn,
  signInAdmin,
  signUp,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * The admin area against the production build: who gets in, what everyone
 * else gets (a 404 like any unknown page, no usage anywhere), and a ban
 * taking effect. The app switches are in admin-switches.spec.ts (they run
 * alone: closing sign-ups or pausing chat would break other tests).
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const ADMIN_PAGES = [
  "/admin",
  "/admin/users",
  "/admin/usage",
  // Paid plans are on in e2e (the mock provider).
  "/admin/revenue",
  "/admin/audit",
  "/admin/settings",
];

/** Keys that only usage has, anywhere in a JSON text or a stream. */
const USAGE_KEY =
  /"(inputTokens|outputTokens|cacheReadTokens|cacheWriteTokens|reasoningTokens|totalTokens|cost|costNanoUsd|currency|modelCalls|toolCalls|interruptedCalls|durationMs|timeToFirstTokenMs)"/;

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    // A 404 page is served with status 404 (like any unknown URL), which
    // the browser notes in the console for the document itself.
    const ownStatus =
      message.text().includes("status of 404") &&
      message.location().url === page.url();
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !ownStatus
    ) {
      // A failed resource names no URL in its text: add where it came from.
      problems.push(`${message.text()} (${message.location().url})`);
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

/** The admin shell's navigation (only an admin's page has it). */
const adminNav = (page: Page) =>
  page.getByRole("navigation", { name: "Admin" });

const notFound = (page: Page) =>
  page.getByRole("heading", { name: "Page not found" });

async function rawGet(session: Session, path: string) {
  const response = await fetch(`${session.baseURL}${path}`, {
    headers: { cookie: session.cookie },
  });
  return { status: response.status, body: await response.text() };
}

test("a normal user finds no admin area, no trace and no usage", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "not-admin");
  const chat = new ChatClient(session);
  const chatId = crypto.randomUUID();

  // The raw stream of a turn carries no usage, start to end.
  const response = await fetch(`${session.baseURL}/api/chat`, {
    method: "POST",
    headers: {
      cookie: session.cookie,
      origin: session.baseURL,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      id: chatId,
      trigger: "submit-message",
      message: {
        id: crypto.randomUUID(),
        role: "user",
        parts: [{ type: "text", text: "Hello, count nothing please" }],
      },
    }),
  });
  expect(response.status).toBe(200);
  const stream = await response.text();
  expect(stream).toContain('"type":"finish"');
  expect(stream).not.toMatch(USAGE_KEY);
  // The context meter's percentage and the answer's credits are there,
  // the token count is not.
  expect(stream).toContain('"contextPercent"');
  expect(stream).toContain('"creditMicros"');
  expect(stream).not.toContain('"contextTokens"');
  await waitForIdle(db, chatId);

  const { rows } = await db.query<{ id: string; run_id: string }>(
    "select id, run_id from message where chat_id = $1 and role = 'assistant'",
    [chatId],
  );
  const answer = rows[0];
  expect(answer).toBeDefined();
  // Stored in full (admins and the books need it)...
  const stored = await db.query<{ metadata: { usage?: object } }>(
    "select metadata from message where id = $1",
    [answer?.id],
  );
  expect(JSON.stringify(stored.rows[0]?.metadata)).toMatch(USAGE_KEY);
  // ...but every way of reading it back is redacted for its owner.
  for (const path of [
    `/api/chats/${chatId}`,
    `/api/chat/${chatId}/runs/${answer?.run_id}/stream`,
    `/api/chats`,
  ]) {
    const read = await rawGet(session, path);
    expect(read.status, path).toBe(200);
    expect(read.body, path).not.toMatch(USAGE_KEY);
  }
  const replay = await chat.reconnect(chatId, { runId: answer?.run_id });
  expect(JSON.stringify(replay.chunks)).not.toMatch(USAGE_KEY);

  // Every admin page is the app's 404; the APIs answer like missing routes.
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  for (const path of [...ADMIN_PAGES, `/admin/users/${session.userId}`]) {
    await page.goto(path);
    await expect(notFound(page), path).toBeVisible();
    await expect(adminNav(page)).toHaveCount(0);
  }
  for (const path of [
    "/api/admin/users",
    `/api/chats/${chatId}/runs`,
    `/api/chats/${chatId}/runs/tools/${crypto.randomUUID()}`,
  ]) {
    const read = await rawGet(session, path);
    expect(read, path).toEqual({
      status: 404,
      body: JSON.stringify({ error: "not_found" }),
    });
  }
  expect((await rawGet(session, "/usage")).status).toBe(404);

  // The chat page renders the answer with no usage or run details.
  await page.goto(`/chat/${chatId}`);
  await expect(
    page.locator('[data-role="assistant"]').filter({ visible: true }),
  ).toHaveCount(1);
  await expect(page.locator('[data-slot="message-usage-trigger"]')).toHaveCount(
    0,
  );
  await page.locator(`[data-chat-id="${chatId}"]`).hover();
  await page
    .locator(`[data-chat-id="${chatId}"]`)
    .getByRole("button", { name: /^Options for / })
    .click();
  await expect(page.getByRole("menuitem", { name: "Export" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Run details" })).toHaveCount(
    0,
  );
  expect(await page.content()).not.toMatch(
    /costNanoUsd|"totalTokens"|"modelCalls"/,
  );
  // Not-found pages log nothing (beyond the browser's note of the status).
  expect(problems).toEqual([]);
});

test("an admin sees the admin area, usage and run details", async ({
  page,
  baseURL,
}) => {
  const admin: AdminSession = await signInAdmin(db, baseURL ?? "", "admin");
  const chat = new ChatClient(admin);
  const chatId = crypto.randomUUID();
  const turn = await chat.send(chatId, "Hello admin");
  expect(turn.finished).toBe(true);
  expect(JSON.stringify(turn.chunks)).toMatch(USAGE_KEY);
  await waitForIdle(db, chatId);
  await chat.send(chatId, "What time is it? mock:tool");
  await waitForIdle(db, chatId);

  // Someone with a profile photo: a photo is served only to its owner, so
  // the admin's list shows their initials, never a picture it cannot load.
  const pictured = await signIn(db, baseURL ?? "", "admin-pictured");
  const photo = new FormData();
  photo.set(
    "photo",
    new Blob([
      new Uint8Array(
        await sharp({
          create: { width: 64, height: 64, channels: 3, background: "#4f7cff" },
        })
          .png()
          .toBuffer(),
      ),
    ]),
    "me.png",
  );
  const uploaded = await fetch(`${baseURL}/api/avatar`, {
    method: "POST",
    headers: { cookie: pictured.cookie, origin: baseURL ?? "" },
    body: photo,
  });
  expect(uploaded.status).toBe(200);

  const problems = watchConsole(page);
  await addCookies(page.context(), admin);
  const avatarRequests: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/avatar") {
      avatarRequests.push(request.url());
    }
  });
  await page.goto(`/admin/users?q=${encodeURIComponent(pictured.email)}`, {
    waitUntil: "networkidle",
  });
  await expect(
    page.getByRole("row").filter({ hasText: pictured.email }),
  ).toBeVisible();
  expect(avatarRequests).toEqual([]);
  for (const path of [...ADMIN_PAGES, `/admin/users/${admin.userId}`]) {
    await page.goto(path);
    await expect(adminNav(page), path).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }), path).toBeVisible();
    await expect(notFound(page)).toHaveCount(0);
  }
  const users = await rawGet(admin, "/api/admin/users?q=e2e-admin");
  expect(users.status).toBe(200);
  expect(JSON.parse(users.body).total).toBeGreaterThanOrEqual(1);

  await page.goto(`/chat/${chatId}`);
  // The answer's cost alone: a token total beside the context meter's reads
  // as the conversation's size.
  await expect(
    page
      .locator('[data-slot="message-usage-trigger"]')
      .filter({ visible: true })
      .last(),
  ).toHaveText(/^<?\$[\d.]+$/);
  // Run details are the chat's, in its menu; a message has none.
  await expect(page.getByRole("button", { name: "Run details" })).toHaveCount(
    0,
  );
  const row = page.locator(`[data-chat-id="${chatId}"]`);
  await row.hover();
  await row.getByRole("button", { name: /^Options for / }).click();
  await page.getByRole("menuitem", { name: "Run details" }).click();
  const details = page.getByRole("dialog", { name: "Run details" });
  const turns = details.locator('[data-slot="run-inspector-turn"]');
  await expect(turns).toHaveCount(2);
  await expect(turns.first()).toContainText("Hello admin");
  // The last turn is open: its tool call opens to what went in and out.
  const call = turns
    .last()
    .getByRole("button", { name: /getCurrentTime/ })
    .first();
  await call.click();
  await expect(
    turns.last().locator('[data-slot="run-inspector-payload"]'),
  ).toHaveCount(2);
  expect(problems).toEqual([]);
});

test("a granted admin without two-step verification is told to turn it on", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "admin-no2fa");
  await grantAdmin(session.email);
  await addCookies(page.context(), session);
  for (const path of ["/admin", "/admin/users"]) {
    await page.goto(path);
    await expect(
      page.getByTestId("admin-needs-two-factor"),
      path,
    ).toBeVisible();
    await expect(adminNav(page)).toHaveCount(0);
  }
  expect((await rawGet(session, "/api/admin/users")).status).toBe(404);
});

test("a banned user is signed out, cannot sign back in, and their answer stops", async ({
  browser,
  baseURL,
}) => {
  const { email, password } = await signUp(db, baseURL ?? "", "banned");
  const userContext = await browser.newContext();
  const userPage = await userContext.newPage();
  await userPage.goto("/sign-in");
  await userPage.getByLabel("Email").fill(email);
  await userPage.getByLabel("Password", { exact: true }).fill(password);
  await expect(userPage.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
  await userPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(userPage).toHaveURL(/\/$/);
  // A slow answer is being written when the ban lands.
  await userPage
    .getByRole("textbox", { name: "Message" })
    .fill("Take your time mock:slow");
  // The page has hydrated once Send lights up; Enter before that is lost.
  await expect(
    userPage.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await userPage.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(userPage).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = userPage.url().split("/").at(-1) ?? "";
  await expect
    .poll(async () => {
      const { rows } = await db.query<{ active_run_id: string | null }>(
        "select active_run_id from chat where id = $1",
        [chatId],
      );
      return rows[0]?.active_run_id ?? null;
    })
    .not.toBeNull();

  // An admin bans them from the user's admin page.
  const admin = await signInAdmin(db, baseURL ?? "", "banner");
  const { rows } = await db.query<{ id: string }>(
    'select id from "user" where email = $1',
    [email],
  );
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  await adminPage.goto(`/admin/users/${rows[0]?.id}`, ADMIN_READY);
  await adminPage.getByRole("button", { name: "Ban", exact: true }).click();
  const dialog = adminPage.getByRole("dialog", { name: /^Ban / });
  await dialog.getByLabel("Reason").fill("e2e");
  await dialog.getByRole("button", { name: "Ban account" }).click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText(/^Banned /).first(),
  );

  // The running answer is stopped and saved.
  await waitForIdle(db, chatId);
  const run = await db.query<{ status: string }>(
    "select status from run where chat_id = $1",
    [chatId],
  );
  expect(run.rows[0]?.status).toBe("stopped");
  // The user's next request finds them signed out. The open page may get
  // there first by itself (its sync request is refused and it replaces
  // itself with sign-in); a reload racing that navigation is aborted, so
  // reload only a page still signed in, and try again if it was aborted.
  await expect(async () => {
    if (!/\/sign-in/.test(userPage.url())) {
      await userPage.reload();
    }
    await expect(userPage).toHaveURL(/\/sign-in/, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await userPage.waitForLoadState();
  // Signing in with the right password says the account is suspended.
  await userPage.getByLabel("Email").fill(email);
  await userPage.getByLabel("Password", { exact: true }).fill(password);
  await expect(userPage.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
  await resetSignInLimits(db);
  await userPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(userPage.getByText(/This account is suspended/)).toBeVisible();
  await expect(userPage).toHaveURL(/\/sign-in/);
  await userContext.close();
  await adminContext.close();
});
