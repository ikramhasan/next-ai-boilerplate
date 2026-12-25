import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Connections in the chat, in a real browser, against the mock model and
 * the mock provider (AI_MOCK=true, COMPOSIO_MOCK=true in
 * playwright.config.ts):
 *
 * - `mock:connect` shows the Connect card with no link anywhere; Connect
 *   opens the (mock) sign-in page in a new tab; Allow turns the card into
 *   one line that says it is connected, and Continue at the end of the
 *   answer sends a message for the user; Deny leaves it not connected.
 * - `mock:integration` in the `ask` mode asks before the write runs
 *   (nothing runs until approved); approve completes, deny is
 *   acknowledged; in the `bypass` mode it completes with no card.
 * - `mock:integration-read` never asks.
 * - The composer's permission picker is saved to the account: it survives
 *   a reload, applies to a new chat and matches the settings page.
 */

test.setTimeout(120_000);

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
): Promise<Session> {
  const session = await signIn(db, baseURL ?? "", label);
  await addSessionCookies(page.context(), session);
  return session;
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

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const user = (page: Page) =>
  page.locator('[data-role="user"]').filter({ visible: true });
/** What the latest answer waits for, on the composer. */
const tray = (page: Page) => page.locator('[data-slot="composer-tray"]');
const connectCard = (page: Page) =>
  tray(page).locator('[data-slot="connect-card"]').filter({ visible: true });
const approvalCard = (page: Page) =>
  page.locator('[data-slot="approval-request"]').filter({ visible: true });
/** The model picker's trigger, which carries the permission mode. */
const picker = (page: Page) =>
  page
    .locator('[data-slot="model-selector-trigger"]')
    .filter({ visible: true });

/** A segment of the permission choice inside the open model picker. */
const modeOption = (page: Page, mode: "ask" | "bypass") =>
  page
    .locator('[data-slot="permission-choice"]')
    .getByRole("radio", { name: mode === "ask" ? "Ask" : "Bypass" });

/** Wait for the latest answer to end (any status but streaming). */
async function answered(page: Page, timeout = 60_000) {
  await expect(assistant(page).last()).not.toHaveAttribute(
    "data-status",
    "streaming",
    { timeout },
  );
}

async function startChat(page: Page, text: string) {
  await page.goto("/", { waitUntil: "networkidle" });
  await composer(page).fill(text);
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
}

/** Switch the composer's picker; bypass asks for confirmation first. */
async function choose(page: Page, mode: "ask" | "bypass") {
  await picker(page).click();
  await modeOption(page, mode).click();
  if (mode === "bypass") {
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(
      "The assistant will send, create, change and delete things in your connected apps without asking first.",
    );
    await dialog.getByRole("button", { name: "Bypass", exact: true }).click();
  }
  await expect(picker(page)).toHaveAttribute("data-permission-mode", mode);
  await expect(picker(page)).not.toHaveAttribute("aria-busy", "true");
  // Ask leaves the popover open (like the effort slider); close it.
  await page.keyboard.press("Escape");
  await expect(modeOption(page, "ask")).toHaveCount(0);
}

/**
 * Connect Google Docs from the catalogue through the mock's sign-in page,
 * so a scripted tool call has an account to act on.
 */
async function connectGoogleDocs(page: Page) {
  await page.goto("/connections?q=google+docs", { waitUntil: "networkidle" });
  const card = page
    .locator('[data-testid="connection-card"][data-slug="googledocs"]')
    .filter({ visible: true });
  await card.getByRole("button", { name: "Connect Google Docs" }).click();
  await expect(page).toHaveURL(/\/connections\/mock-authorize\?token=/);
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page).toHaveURL(/\/connections(\?|$)/);
  await expect(card).toContainText("Connected");
}

/** The multi-execute calls of a user that ran (not only asked). */
async function executedCalls(userId: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    `select count(*) from tool_call
      where user_id = $1 and tool_name = 'COMPOSIO_MULTI_EXECUTE_TOOL'
        and status not in ('awaiting-approval', 'denied')`,
    [userId],
  );
  return Number(rows[0]?.count ?? 0);
}

/** What the user's app calls were charged for, before markup. */
async function appCharges(userId: string) {
  const { rows } = await db.query(
    `select operation, units, cost_nano_usd::int as cost
     from tool_charge where user_id = $1`,
    [userId],
  );
  return rows;
}

/**
 * The page's markup, minus the two things that name the provider by
 * design and are never shown: the logo host every app tile loads from and
 * the internal tool names (`COMPOSIO_*`, kept for the model).
 */
async function pageMarkup(page: Page): Promise<string> {
  return page.evaluate(() =>
    document.documentElement.outerHTML
      .replaceAll("https://logos.composio.dev/", "")
      .replace(/COMPOSIO_[A-Z_]+/g, ""),
  );
}

test("connect from the chat: the tray, a new tab, Allow, connected in place, Continue", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "chat-connect");
  await startChat(page, "Write a doc mock:connect");
  await answered(page);

  // One app to connect: one line on the composer, one button.
  const card = connectCard(page);
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("data-compact", "");
  await expect(
    card.getByRole("heading", { name: "Connect Google Docs" }),
  ).toBeVisible();
  const app = card.locator(
    '[data-slot="connect-app"][data-toolkit="googledocs"]',
  );
  await expect(app).toHaveAttribute("data-status", "needs-connection");
  // The message says where it stopped.
  const waiting = assistant(page).last().locator('[data-slot="waiting-line"]');
  await expect(waiting).toHaveText("Google Docs needs connecting");

  // Put away, the tray comes back from the message's line.
  await tray(page).getByRole("button", { name: "Not now" }).click();
  await expect(tray(page)).toHaveCount(0);
  await waiting.click();
  await expect(card).toBeVisible();

  // No link, and no word of the provider, until the user asks for one.
  expect(await pageMarkup(page)).not.toMatch(/mock-authorize|composio/i);
  await expect(page.locator("body")).not.toContainText(/composio/i, {
    useInnerText: true,
  });
  await expect(assistant(page).last()).not.toContainText(/https?:\/\//);

  const popup = page.context().waitForEvent("page");
  await card.getByRole("button", { name: "Connect Google Docs" }).click();
  const tab = await popup;
  await expect(tab).toHaveURL(/\/connections\/mock-authorize\?token=/);
  // The chat stayed put.
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(
    tab.getByRole("heading", { name: "Connect Google Docs?" }),
  ).toBeVisible();
  await tab.getByRole("button", { name: "Allow" }).click();
  await expect(tab.getByTestId("connection-callback-title")).toHaveText(
    "Google Docs is connected",
  );
  await tab.close();

  // The callback tab told this one: without a reload, the message's line
  // says so and the tray offers Continue.
  const settled = assistant(page).last().locator('[data-slot="connect-card"]');
  await expect(settled).toContainText("Google Docs is connected");
  await expect(waiting).toHaveCount(0);
  const proceed = tray(page).getByRole("button", {
    name: "Continue",
    exact: true,
  });
  await expect(proceed).toBeVisible();
  await expect(tray(page)).toContainText("Google Docs is connected");
  await proceed.click();
  await expect(user(page).last().locator("[data-quotable]")).toHaveText(
    "I've connected Google Docs.",
  );
  await answered(page);
  // Once the conversation moved on, the tray is gone and the row stays.
  await expect(tray(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toHaveCount(0);
  await expect(
    assistant(page).first().locator('[data-slot="connect-card"]'),
  ).toContainText("Google Docs is connected");
  expect(problems).toEqual([]);
});

test("deny in the sign-in tab: the app stays not connected", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "chat-connect-deny");
  await startChat(page, "Write a doc mock:connect");
  await answered(page);
  const card = connectCard(page);
  const popup = page.context().waitForEvent("page");
  await card.getByRole("button", { name: "Connect Google Docs" }).click();
  const tab = await popup;
  await tab.getByRole("button", { name: "Deny" }).click();
  await expect(tab.getByTestId("connection-callback-title")).toHaveText(
    "Google Docs wasn't connected",
  );
  await tab.close();
  await page.bringToFront();
  await expect(
    card.locator('[data-slot="connect-app"][data-toolkit="googledocs"]'),
  ).toHaveAttribute("data-status", "needs-connection");
  // The flow is over: Connect again, and no Continue.
  await expect(
    card.getByRole("button", { name: "Connect Google Docs" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toHaveCount(0);
});

test("a blocked tab gets a plain link instead", async ({ page, baseURL }) => {
  await signedIn(page, baseURL, "chat-connect-blocked");
  await startChat(page, "Write a doc mock:connect");
  await answered(page);
  await page.evaluate(() => {
    window.open = () => null;
  });
  const card = connectCard(page);
  await card.getByRole("button", { name: "Connect Google Docs" }).click();
  const link = card.getByRole("link", {
    name: "Open the sign-in page for Google Docs",
  });
  await expect(link).toHaveAttribute(
    "href",
    /\/connections\/mock-authorize\?token=/,
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

test("ask mode: an app write waits for approval; approve runs it, deny does not", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "chat-integration-ask");
  await connectGoogleDocs(page);
  await startChat(page, "Make meeting notes mock:integration");
  await expect(approvalCard(page)).toBeVisible({ timeout: 60_000 });
  await expect(approvalCard(page)).toContainText(
    "Create document markdown with Google Docs?",
  );
  // The arguments in words, never JSON.
  await expect(approvalCard(page)).toContainText("Markdown text");
  await expect(approvalCard(page)).not.toContainText("{");
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "awaiting-approval",
  );
  expect(await executedCalls(session.userId)).toBe(0);

  await approvalCard(page).getByRole("button", { name: "Run" }).click();
  await expect(assistant(page).last()).toContainText(
    "Done. I created the document in Google Docs.",
    { timeout: 60_000 },
  );
  expect(await executedCalls(session.userId)).toBe(1);

  await startChat(page, "Make them again mock:integration");
  await expect(approvalCard(page)).toBeVisible({ timeout: 60_000 });
  await approvalCard(page).getByRole("button", { name: "Decline" }).click();
  await expect(assistant(page).last()).toContainText(
    "Understood, I did not create the document.",
    { timeout: 60_000 },
  );
  expect(await executedCalls(session.userId)).toBe(1);
});

test("bypass mode: the write runs with no card; reads never ask", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "chat-integration-bypass");
  await connectGoogleDocs(page);
  await page.goto("/", { waitUntil: "networkidle" });
  await choose(page, "bypass");
  await startChat(page, "Make meeting notes mock:integration");
  await answered(page);
  await expect(assistant(page).last()).toContainText(
    "Done. I created the document in Google Docs.",
  );
  await expect(approvalCard(page)).toHaveCount(0);
  expect(await executedCalls(session.userId)).toBe(1);
  // The app call is charged by the time the answer is done.
  expect(await appCharges(session.userId)).toEqual([
    { operation: "composio.app", units: 1, cost: 500_000 },
  ]);

  await page.goto("/", { waitUntil: "networkidle" });
  await choose(page, "ask");
  await startChat(page, "Find the notes mock:integration-read");
  await answered(page);
  await expect(assistant(page).last()).toContainText(
    "I searched your Google Docs for the meeting notes.",
  );
  await expect(approvalCard(page)).toHaveCount(0);
});

test("bypass mode: a note is an ordinary row, not an answered approval", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "chat-note-bypass");
  await page.goto("/", { waitUntil: "networkidle" });
  await choose(page, "bypass");
  await startChat(page, "Remind me mock:approval");
  await answered(page);
  await expect(approvalCard(page)).toHaveCount(0);
  await expect(page.locator('[data-slot="waiting-line"]')).toHaveCount(0);
  await expect(
    page.locator('[data-tool="sendNoteToSelf"]').filter({ visible: true }),
  ).toContainText("Sent a note to your email");
});

test("the picker's choice is saved: reload, a new chat, the settings page, other tabs", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "chat-permission-picker");
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(picker(page)).toHaveAttribute("data-permission-mode", "ask");

  // Cancelling the confirmation changes nothing.
  await picker(page).click();
  await modeOption(page, "bypass").click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Cancel" })
    .click();
  // Focus returns to the trigger; the popover stays closed.
  await expect(picker(page)).toBeFocused();
  await expect(modeOption(page, "bypass")).toHaveCount(0);
  await expect(picker(page)).toHaveAttribute("data-permission-mode", "ask");

  await choose(page, "bypass");
  await page.reload({ waitUntil: "networkidle" });
  await expect(picker(page)).toHaveAttribute("data-permission-mode", "bypass");

  // A chat started now uses it, and so does the settings page.
  await startChat(page, "Hello");
  await expect(picker(page)).toHaveAttribute("data-permission-mode", "bypass");
  await page.goto("/settings/permissions", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("radio", { name: "Bypass", exact: true }),
  ).toBeChecked();

  // A change in one tab reaches another without a reload.
  const other = await page.context().newPage();
  await other.goto("/", { waitUntil: "networkidle" });
  await expect(picker(other)).toHaveAttribute("data-permission-mode", "bypass");
  // The server's HTML already says so: open and close the menu to know the
  // tab is live (hydrated, so listening for other tabs) before changing.
  await picker(other).click();
  await expect(modeOption(other, "ask")).toBeVisible();
  await other.keyboard.press("Escape");
  await expect(modeOption(other, "ask")).toHaveCount(0);
  await page.getByRole("radio", { name: "Ask first", exact: true }).click();
  await expect(page.getByText("Saving")).toHaveCount(0);
  await expect(picker(other)).toHaveAttribute("data-permission-mode", "ask");
  await other.close();
  expect(problems).toEqual([]);
});

test("switching back to ask, then sending at once, never runs in bypass", async ({
  page,
  baseURL,
}) => {
  const session = await signedIn(page, baseURL, "chat-permission-race");
  await page.goto("/", { waitUntil: "networkidle" });
  await choose(page, "bypass");
  // Slow the save down so the message is sent while it is in flight.
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (
      request.method() === "POST" &&
      (request.headers()["next-action"] ?? "") !== ""
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });
  await picker(page).click();
  await modeOption(page, "ask").click();
  await page.keyboard.press("Escape");
  await composer(page).fill("Make meeting notes mock:integration");
  await composer(page).press("Enter");
  await expect(approvalCard(page)).toBeVisible({ timeout: 60_000 });
  expect(await executedCalls(session.userId)).toBe(0);
});

test("in Bengali: the Connect card, the picker and the approval card", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "chat-connections-bn");
  // The account's language and this browser's choice (as the switcher does).
  await db.query(`update "user" set locale = 'bn' where id = $1`, [
    session.userId,
  ]);
  await page
    .context()
    .addCookies([{ name: "app_locale", value: "bn", url: session.baseURL }]);
  const message = page.getByRole("textbox", { name: "বার্তা" });
  async function send(text: string) {
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await message.fill(text);
    await message.press("Enter");
    await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  }

  await send("একটি ডক লিখুন mock:connect");
  await answered(page);
  const card = connectCard(page);
  await expect(
    card.getByRole("heading", { name: "Google Docs সংযোগ করুন" }),
  ).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Google Docs সংযোগ করুন" }),
  ).toHaveText("সংযোগ করুন");
  // The connection tools' lines in the thinking block are Bengali too.
  await expect(assistant(page).last()).not.toContainText(
    /Looking for tools|Found tools|Checking the connection/,
  );

  // The model picker names the modes in Bengali.
  await expect(picker(page)).toHaveAttribute("data-permission-mode", "ask");
  await picker(page).click();
  await expect(
    page.getByRole("radiogroup", { name: "অনুমতি" }).getByRole("radio"),
  ).toHaveText(["জিজ্ঞেস", "সরাসরি"]);
  await page.keyboard.press("Escape");

  await send("মিটিংয়ের নোট বানান mock:integration");
  const approval = approvalCard(page);
  await expect(approval).toBeVisible({ timeout: 60_000 });
  await expect(
    approval.getByRole("heading", {
      name: "Google Docs-এ “Create document markdown” চালাবেন?",
    }),
  ).toBeVisible();
  // Argument names are the app's data; the buttons are Bengali.
  await expect(approval).toContainText("Markdown text");
  await expect(approval.getByRole("button", { name: "চালান" })).toBeVisible();
  await approval.getByRole("button", { name: "প্রত্যাখ্যান করুন" }).click();
  await expect(assistant(page).last()).toContainText(
    "Understood, I did not create the document.",
    { timeout: 60_000 },
  );
  const declined = page
    .locator('[data-slot="tool-row"][data-tool="COMPOSIO_MULTI_EXECUTE_TOOL"]')
    .filter({ visible: true });
  await expect(declined).toContainText(
    "Google Docs-এ “Create document markdown” চালানো হয়নি",
  );

  // A stored message reads in the viewer's language after a reload.
  await page.reload({ waitUntil: "networkidle" });
  await expect(declined).toContainText(
    "Google Docs-এ “Create document markdown” চালানো হয়নি",
  );
  expect(problems).toEqual([]);
});
