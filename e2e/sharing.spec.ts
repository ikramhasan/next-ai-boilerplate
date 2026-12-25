import { readFile } from "node:fs/promises";
import {
  type Browser,
  type BrowserContext,
  expect as baseExpect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import type { Client } from "pg";
import sharp from "sharp";
import { addCookies } from "./admin-helpers.mts";
import {
  ChatClient,
  database,
  resetSignInLimits,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Sharing a chat (`src/lib/sharing/`, docs/architecture.md "Sharing") in a
 * real browser with the mock model: the owner shares from the chat's row
 * menu; viewers open `/share/<id>` signed out (public), signed in with the
 * invited address, signed in with another one, or after creating an
 * account from the invitation email. Every test makes its own users and
 * chats; every page it opens must log no console error or warning.
 */

test.setTimeout(120_000);

/**
 * Sharing changes are server actions (an invitation also waits for the SMTP
 * server), sign-up hashes a password and images are re-encoded on upload:
 * outcomes get longer than the default 5 s to show.
 */
const expect = baseExpect.configure({ timeout: 15_000 });

const MAILPIT = "http://127.0.0.1:54333/api/v1";
const SHARE_PATH = /\/share\/[0-9a-f-]{36}$/;

/** The answer `mock:markdown` writes (`src/lib/ai/mock/scenarios.ts`). */
const MARKDOWN_HEADING = "Comparing the options";

const SHARED_NOTICE =
  "Sign in with the email address this chat was shared with.";

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

// --- Console -----------------------------------------------------------------------------

/**
 * Console errors and warnings (and uncaught errors) of every page watched,
 * except the one from Cloudflare's own script (`turnstileFrameNotLoaded`).
 */
function consoleWatcher() {
  const problems: string[] = [];
  return {
    problems,
    watch(page: Page) {
      page.on("console", (message) => {
        if (
          (message.type() === "error" || message.type() === "warning") &&
          !turnstileFrameNotLoaded(message)
        ) {
          problems.push(`${page.url()}: ${message.text()}`);
        }
      });
      page.on("pageerror", (error) =>
        problems.push(`${page.url()}: ${error.message}`),
      );
      return page;
    },
  };
}

// --- People and contexts --------------------------------------------------------------------

/** A signed-in user with a recognisable display name. */
async function person(baseURL: string, label: string, name: string) {
  const session = await signIn(db, baseURL, label);
  await db.query(`update "user" set name = $1 where id = $2`, [
    name,
    session.userId,
  ]);
  return session;
}

/** A new browser context with `session`'s cookies, or none (signed out). */
async function contextFor(
  browser: Browser,
  baseURL: string,
  session: Session | null,
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL });
  if (session) {
    await addCookies(context, session);
  }
  return context;
}

async function openPage(
  context: BrowserContext,
  watcher: ReturnType<typeof consoleWatcher>,
): Promise<Page> {
  return watcher.watch(await context.newPage());
}

// --- Chats -------------------------------------------------------------------------------------

/** A chat with one finished turn, created over HTTP. */
async function chatWith(session: Session, text: string): Promise<string> {
  const chatId = crypto.randomUUID();
  const turn = await new ChatClient(session).send(chatId, text);
  expect(turn.status).toBe(200);
  await waitForIdle(db, chatId);
  return chatId;
}

/** The owner's chat page, hydrated (the row menu needs its handlers). */
async function openOwnChat(page: Page, chatId: string) {
  await page.goto(`/chat/${chatId}`, { waitUntil: "networkidle" });
  await expect(chatRow(page, chatId)).toBeVisible();
  await hydrated(page.locator('main [data-role="assistant"]').last());
  await hydrated(page.getByRole("textbox", { name: "Message" }));
}

/**
 * Wait until React has hydrated `element` (it carries React's fiber). A
 * modal opened before the chat's streamed content hydrates marks that
 * server HTML `aria-hidden`, and React reports a hydration mismatch.
 */
async function hydrated(element: Locator) {
  await expect
    .poll(() =>
      element.evaluate((node) =>
        Object.keys(node).some((key) => key.startsWith("__reactFiber")),
      ),
    )
    .toBe(true);
}

const chatRow = (page: Page, chatId: string) =>
  page.locator(`[data-chat-id="${chatId}"]`).filter({ visible: true });

const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });

/** The row's options menu → Share; resolves once the settings loaded. */
async function openShareDialog(page: Page, chatId: string): Promise<Locator> {
  await chatRow(page, chatId)
    .getByRole("button", { name: /^Options for / })
    .click();
  await page.getByRole("menuitem", { name: /^Share/ }).click();
  const dialog = page.getByRole("dialog", { name: /^Share “/ });
  await expect(
    dialog.getByRole("textbox", { name: "Email addresses to invite" }),
  ).toBeVisible();
  return dialog;
}

const copyLinkButton = (dialog: Locator) =>
  dialog.getByRole("button", { name: "Copy link" });

/** The share's link, as "Copy link" puts it on the clipboard. */
async function shareLinkOf(dialog: Locator): Promise<string> {
  const page = dialog.page();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(page.url()).origin,
  });
  await copyLinkButton(dialog).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(SHARE_PATH);
  return link;
}

const accessSelect = (dialog: Locator) =>
  dialog.getByRole("combobox", { name: "Who can open the link" });

/** Pick who can open the link (the one access control). */
async function chooseAccess(
  dialog: Locator,
  access: "Anyone with the link" | "Only invited people",
) {
  await accessSelect(dialog).click();
  await dialog.page().getByRole("option", { name: access }).click();
}

/**
 * "Anyone with the link"; the share's link. The select turns at once (it
 * is optimistic): the row's marker is what the server's answer sets.
 */
async function makePublic(
  page: Page,
  chatId: string,
  dialog: Locator,
): Promise<string> {
  await chooseAccess(dialog, "Anyone with the link");
  await expect(accessSelect(dialog)).toHaveText(/Anyone with the link/);
  await expect(sharingMarker(page, chatId)).toHaveAttribute(
    "data-sharing",
    "public",
  );
  return shareLinkOf(dialog);
}

/** The row's shared marker (in the DOM, if hidden from roles under a modal). */
const sharingMarker = (page: Page, chatId: string) =>
  chatRow(page, chatId).locator('[data-slot="chat-sharing"]');

/**
 * Type an address and click Send straight away, as a person does (no Enter
 * first: the click itself must send what is typed, even when turning it
 * into a chip wraps the field). Resolves when the address is listed.
 */
async function invite(dialog: Locator, email: string) {
  await dialog
    .getByRole("textbox", { name: "Email addresses to invite" })
    .fill(email);
  await dialog.getByRole("button", { name: "Invite", exact: true }).click();
  // Sending waits for the SMTP server.
  await expect(
    dialog.getByRole("button", { name: `Remove access for ${email}` }),
  ).toBeVisible();
  // The list of people never scrolls sideways.
  const people = dialog.getByRole("list", { name: "People with access" });
  expect(
    await people.evaluate((list) => list.scrollWidth - list.clientWidth),
  ).toBe(0);
}

async function closeDialog(dialog: Locator) {
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
}

/** The shared page's conversation (`SharedChatConversation`). */
const conversation = (page: Page) =>
  page.getByRole("list", { name: "Conversation" });

function shareIdOf(link: string): string {
  return new URL(link).pathname.split("/").at(-1) ?? "";
}

/** Where a visitor without access is sent: sign-in, coming back here. */
function signInFor(shareId: string): RegExp {
  return new RegExp(
    `/sign-in\\?next=${encodeURIComponent(`/share/${shareId}`)}$`,
  );
}

// --- Mailpit -------------------------------------------------------------------------------------

async function mailTo(to: string, subject: RegExp): Promise<string> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const search = await fetch(
      `${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await search.json()) as {
      messages: { ID: string; Subject: string }[];
    };
    const match = messages.find((message) => subject.test(message.Subject));
    if (match) {
      const detail = await fetch(`${MAILPIT}/message/${match.ID}`);
      return ((await detail.json()) as { Text: string }).Text;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}

/** The `/share/<id>` link of the invitation sent to `to`. */
async function invitationLink(to: string): Promise<string> {
  const text = await mailTo(to, /shared a chat with you$/);
  const link = text.match(/https?:\/\/\S+\/share\/[0-9a-f-]{36}/)?.[0];
  expect(link, "invitation link").toBeTruthy();
  return link ?? "";
}

// --- Auth forms ------------------------------------------------------------------------------------

/**
 * The page on screen. After a client-side navigation Next keeps the previous
 * page mounted but hidden, so two forms with the same labels can exist.
 */
const shown = (page: Page) => page.locator("main").filter({ visible: true });

async function waitForCaptcha(scope: Locator) {
  await expect(scope.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
}

/** Usage keys a viewer must never receive, plain or escaped in the RSC payload. */
const USAGE_IN_HTML =
  /\\*"(?:usage|creditMicros|contextPercent|inputTokens|outputTokens|cacheReadTokens|totalTokens|costNanoUsd|requestedModel|runId)\\*"\s*:/;

// --- Tests -------------------------------------------------------------------------------------------

test("share from the row menu: a public link opens signed out, read-only and anonymous", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerName = `Owner ${tag}`;
  const owner = await person(base, "share-public", ownerName);
  const chatId = await chatWith(owner, `Compare storage ${tag} mock:markdown`);

  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: base,
  });
  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  // Not shared yet: no marker on the row.
  await expect(sharingMarker(page, chatId)).toHaveCount(0);

  const dialog = await openShareDialog(page, chatId);
  const link = await makePublic(page, chatId, dialog);
  expect(new URL(link).origin).toBe(new URL(base).origin);
  // "Copied" for a moment, then the label is back.
  await expect(copyLinkButton(dialog)).toBeVisible({ timeout: 5_000 });
  await closeDialog(dialog);
  await expect(sharingMarker(page, chatId)).toHaveAttribute(
    "data-sharing",
    "public",
  );

  const anonymous = await contextFor(browser, base, null);
  try {
    const viewer = await openPage(anonymous, watcher);
    await viewer.goto(link);
    await expect(viewer).toHaveURL(link);
    await expect(conversation(viewer)).toContainText(`Compare storage ${tag}`);
    await expect(
      conversation(viewer).getByRole("heading", { name: MARKDOWN_HEADING }),
    ).toBeVisible();
    // One action: Sign in, which comes back here.
    await expect(viewer.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      `/sign-in?next=${encodeURIComponent(new URL(link).pathname)}`,
    );
    // Read-only: no composer, no regenerate, no usage or credits.
    await expect(viewer.getByRole("textbox", { name: "Message" })).toHaveCount(
      0,
    );
    await expect(
      viewer.getByRole("button", { name: /Regenerate/i }),
    ).toHaveCount(0);
    await expect(viewer.locator('[data-slot="credit-meter"]')).toHaveCount(0);
    await expect(viewer.locator("body")).not.toContainText(/credit/i);
    // A public share names nobody: not the owner's address, not their name.
    await expect(viewer.locator("body")).not.toContainText(ownerName);
    const html = await viewer.content();
    expect(html).not.toContain(owner.email);
    const raw = await (await anonymous.request.get(link)).text();
    expect(raw).toContain(`Compare storage ${tag}`);
    expect(raw).not.toContain(owner.email);
    expect(raw).not.toContain(ownerName);
    expect(raw).not.toMatch(USAGE_IN_HTML);
  } finally {
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("invite by email: only the invited address gets in", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerName = `Owner ${tag}`;
  const owner = await person(base, "share-owner", ownerName);
  const invited = await signIn(db, base, "share-invited");
  const stranger = await signIn(db, base, "share-stranger");
  const chatId = await chatWith(owner, `Invite only ${tag} mock:markdown`);

  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  await invite(dialog, invited.email);
  await expect(page.getByText("Invitation sent to 1 person")).toBeVisible();
  await expect(accessSelect(dialog)).toHaveText(/Only invited people/);
  const link = await shareLinkOf(dialog);
  const shareId = shareIdOf(link);
  await closeDialog(dialog);
  await expect(sharingMarker(page, chatId)).toHaveAttribute(
    "data-sharing",
    "restricted",
  );

  // The invitation reaches the invited address, with the share's link.
  const mailed = await invitationLink(invited.email);
  expect(new URL(mailed).pathname).toBe(new URL(link).pathname);

  const invitedContext = await contextFor(browser, base, invited);
  const strangerContext = await contextFor(browser, base, stranger);
  const anonymous = await contextFor(browser, base, null);
  try {
    const reader = await openPage(invitedContext, watcher);
    await reader.goto(mailed);
    await expect(conversation(reader)).toContainText(`Invite only ${tag}`);
    await expect(reader.getByText(`Shared by ${ownerName}`)).toBeVisible();
    await expect(reader.getByRole("textbox", { name: "Message" })).toHaveCount(
      0,
    );

    const outsider = await openPage(strangerContext, watcher);
    await outsider.goto(link);
    await expect(
      outsider.getByRole("heading", { name: "This chat isn't available" }),
    ).toBeVisible();
    await expect(outsider.locator("body")).not.toContainText(
      `Invite only ${tag}`,
    );
    await expect(outsider.locator("body")).not.toContainText(ownerName);
    const raw = await (await strangerContext.request.get(link)).text();
    expect(raw).not.toContain(`Invite only ${tag}`);
    expect(raw).not.toContain(owner.email);

    const visitor = await openPage(anonymous, watcher);
    await visitor.goto(link);
    await expect(visitor).toHaveURL(signInFor(shareId));
    await expect(visitor.getByText(SHARED_NOTICE)).toBeVisible();
    await expect(visitor.locator("body")).not.toContainText(
      `Invite only ${tag}`,
    );
  } finally {
    await invitedContext.close();
    await strangerContext.close();
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("an invited address without an account signs up from the email and lands on the chat", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  test.setTimeout(180_000);
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerName = `Owner ${tag}`;
  const owner = await person(base, "share-inviter", ownerName);
  const chatId = await chatWith(owner, `Welcome aboard ${tag} mock:markdown`);
  const newcomer = `e2e-share-new-${tag}@example.com`;
  const password = `e2e ${crypto.randomUUID()} pass`;

  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  await invite(dialog, newcomer);
  const shareId = shareIdOf(await shareLinkOf(dialog));
  await closeDialog(dialog);

  const fresh = await contextFor(browser, base, null);
  try {
    const visitor = await openPage(fresh, watcher);
    await resetSignInLimits(db);
    await visitor.goto(await invitationLink(newcomer));
    await expect(visitor).toHaveURL(signInFor(shareId));
    await expect(visitor.getByText(SHARED_NOTICE)).toBeVisible();

    const createAccount = visitor.getByRole("link", {
      name: "Create an account",
    });
    await hydrated(createAccount);
    await createAccount.click();
    await expect(visitor).toHaveURL(
      `/sign-up?next=${encodeURIComponent(`/share/${shareId}`)}`,
    );
    await expect(
      shown(visitor).getByText(
        "Use the email address this chat was shared with.",
      ),
    ).toBeVisible();
    await shown(visitor).getByLabel("Name").fill(`Newcomer ${tag}`);
    await shown(visitor).getByLabel("Email").fill(newcomer);
    await shown(visitor).getByLabel("Password", { exact: true }).fill(password);
    await waitForCaptcha(shown(visitor));
    await shown(visitor)
      .getByRole("button", { name: "Create account" })
      .click();
    await expect(visitor).toHaveURL(/\/check-email\?next=/);

    const confirmation = await mailTo(newcomer, /Confirm your email/);
    const verify = confirmation.match(
      /https?:\/\/\S+\/api\/auth\/verify-email\S+/,
    )?.[0];
    expect(verify, "verification link").toBeTruthy();
    await visitor.goto(verify ?? "");
    await expect(
      visitor.getByRole("heading", { name: "Email confirmed" }),
    ).toBeVisible();

    const signInLink = visitor.getByRole("link", { name: "Sign in" });
    await hydrated(signInLink);
    await signInLink.click();
    await expect(visitor).toHaveURL(signInFor(shareId));
    await resetSignInLimits(db);
    await shown(visitor).getByLabel("Email").fill(newcomer);
    await shown(visitor).getByLabel("Password", { exact: true }).fill(password);
    await waitForCaptcha(shown(visitor));
    await shown(visitor)
      .getByRole("button", { name: "Sign in", exact: true })
      .click();

    await expect(visitor).toHaveURL(new RegExp(`/share/${shareId}$`));
    await expect(conversation(visitor)).toContainText(`Welcome aboard ${tag}`);
    await expect(visitor.getByText(`Shared by ${ownerName}`)).toBeVisible();

    // The chat is in "Shared with me" from now on.
    await visitor.goto("/", { waitUntil: "networkidle" });
    await hydrated(visitor.getByRole("textbox", { name: "Message" }));
    await visitor.getByRole("button", { name: /^Account:/ }).click();
    await visitor.getByRole("menuitem", { name: /^Shared chats/ }).click();
    await expect(visitor).toHaveURL(/\/shared$/);
    await expect(
      visitor.getByRole("heading", { level: 1, name: "Shared chats" }),
    ).toBeVisible();
    const list = visitor.locator('[data-slot="shared-with-me"]');
    await expect(
      list.getByRole("link", { name: new RegExp(ownerName) }),
    ).toHaveAttribute("href", `/share/${shareId}`);
  } finally {
    await fresh.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("shared with me: a count until the chat is opened, then no marker", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerName = `Owner ${tag}`;
  const owner = await person(base, "share-giver", ownerName);
  const reader = await signIn(db, base, "share-reader");
  const chatId = await chatWith(owner, `For your eyes ${tag} mock:markdown`);

  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  await invite(dialog, reader.email);
  const shareId = shareIdOf(await shareLinkOf(dialog));
  await closeDialog(dialog);

  const readerContext = await contextFor(browser, base, reader);
  try {
    const home = await openPage(readerContext, watcher);
    await home.goto("/", { waitUntil: "networkidle" });
    await hydrated(home.getByRole("textbox", { name: "Message" }));
    const account = home.getByRole("button", { name: /^Account:/ });
    await expect(account).toHaveAccessibleName(/, 1 new shared chat$/);
    await account.click();
    const item = home.getByRole("menuitem", { name: /^Shared chats/ });
    await expect(item).toContainText("1");
    await item.click();

    await expect(home).toHaveURL(/\/shared$/);
    const list = home.locator('[data-slot="shared-with-me"]');
    const row = list.getByRole("link", { name: new RegExp(ownerName) });
    await expect(row).toHaveAttribute("href", `/share/${shareId}`);
    await expect(row.locator('[data-slot="shared-new"]')).toHaveText("New");
    await row.click();
    await expect(home).toHaveURL(new RegExp(`/share/${shareId}$`));
    await expect(conversation(home)).toContainText(`For your eyes ${tag}`);

    // Opened: no count, no "New".
    await home.goto("/", { waitUntil: "networkidle" });
    await hydrated(home.getByRole("textbox", { name: "Message" }));
    await expect(account).not.toHaveAccessibleName(/new shared chat/);
    await account.click();
    await expect(item).not.toContainText(/\d/);
    await item.click();
    await expect(row).toHaveAttribute("href", `/share/${shareId}`);
    await expect(row.locator('[data-slot="shared-new"]')).toHaveCount(0);
  } finally {
    await readerContext.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("shared by me: every link, told apart, to open, copy and stop", async ({
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const owner = await person(base, "share-mine", `Owner ${tag}`);
  const openChat = await chatWith(owner, `Public one ${tag}`);
  const closedChat = await chatWith(owner, `Private one ${tag}`);
  await addCookies(page.context(), owner);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(base).origin,
  });

  await openOwnChat(page, openChat);
  let dialog = await openShareDialog(page, openChat);
  const link = await makePublic(page, openChat, dialog);
  await closeDialog(dialog);
  dialog = await openShareDialog(page, closedChat);
  await invite(dialog, `friend-${tag}@example.com`);
  await closeDialog(dialog);

  await page.goto("/shared", { waitUntil: "networkidle" });
  await expect(page.getByText("Nothing shared with you yet.")).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Shared chats" });
  await tabs.getByRole("link", { name: "Shared by me" }).click();
  await expect(page).toHaveURL(/\/shared\/by-me$/);
  await expect(
    tabs.getByRole("link", { name: "Shared by me" }),
  ).toHaveAttribute("aria-current", "page");

  const rows = page.locator('[data-slot="shared-by-me"] > li');
  const open = rows.filter({ hasText: "Anyone with the link" });
  const closed = rows.filter({ hasText: "1 person" });
  await expect(rows).toHaveCount(2);
  await expect(open).toHaveCount(1);
  await expect(closed).toHaveCount(1);
  // Nothing about whether the invited person looked.
  await expect(closed).not.toContainText(/opened|viewed|seen/i);

  await open.getByRole("button", { name: /^Copy link to / }).click();
  await expect(open.getByRole("status")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

  await open.getByRole("button", { name: /^Stop sharing / }).click();
  await page
    .getByRole("alertdialog", { name: "Stop sharing?" })
    .getByRole("button", { name: "Stop sharing" })
    .click();
  await expect(open).toHaveCount(0);
  await expect(closed).toHaveCount(1);
  await expect(sharingMarker(page, openChat)).toHaveCount(0);
  await expect(sharingMarker(page, closedChat)).toHaveCount(1);
  const gone = await page.request.get(`/api/chats/${openChat}/share`);
  expect(await gone.json()).toEqual({ share: null, publicLinks: true });

  await closed.getByRole("link").click();
  await expect(page).toHaveURL(SHARE_PATH);
  await expect(conversation(page)).toContainText(`Private one ${tag}`);

  expect(watcher.problems).toEqual([]);
});

test("a share is a snapshot until the owner updates the link", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const owner = await person(base, "share-snapshot", `Owner ${tag}`);
  const chatId = await chatWith(owner, `First thoughts ${tag} mock:markdown`);

  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  const link = await makePublic(page, chatId, dialog);
  // Up to date: nothing to say.
  await expect(dialog.getByText("New messages aren't shared yet.")).toHaveCount(
    0,
  );
  await closeDialog(dialog);

  const later = `Afterthought ${crypto.randomUUID().slice(0, 8)}`;
  const turn = await new ChatClient(owner).send(chatId, later);
  expect(turn.status).toBe(200);
  await waitForIdle(db, chatId);

  const anonymous = await contextFor(browser, base, null);
  try {
    const viewer = await openPage(anonymous, watcher);
    await viewer.goto(link);
    await expect(conversation(viewer)).toContainText(`First thoughts ${tag}`);
    await expect(viewer.locator("body")).not.toContainText(later);

    await openOwnChat(page, chatId);
    const again = await openShareDialog(page, chatId);
    await expect(
      again.getByText("New messages aren't shared yet."),
    ).toBeVisible();
    await again.getByRole("button", { name: "Update", exact: true }).click();
    await expect(page.getByText("Link updated")).toBeAttached();
    await expect(
      again.getByText("New messages aren't shared yet."),
    ).toHaveCount(0);
    // Updating keeps the link.
    expect(await shareLinkOf(again)).toBe(link);
    await closeDialog(again);

    await viewer.reload();
    await expect(conversation(viewer)).toContainText(later);
    await expect(conversation(viewer)).toContainText(`First thoughts ${tag}`);
  } finally {
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("removing a person and stopping sharing cut access", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const owner = await person(base, "share-stop", `Owner ${tag}`);
  const invited = await signIn(db, base, "share-removed");
  const chatId = await chatWith(owner, `Short lived ${tag} mock:markdown`);

  await addCookies(page.context(), owner);
  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  await invite(dialog, invited.email);
  const link = await shareLinkOf(dialog);
  const shareId = shareIdOf(link);

  const invitedContext = await contextFor(browser, base, invited);
  const anonymous = await contextFor(browser, base, null);
  try {
    const reader = await openPage(invitedContext, watcher);
    await reader.goto(link);
    await expect(conversation(reader)).toContainText(`Short lived ${tag}`);

    // Remove the person: their next visit finds nothing.
    await dialog
      .getByRole("button", { name: `Remove access for ${invited.email}` })
      .click();
    await expect(
      page.getByText(`${invited.email} can no longer open this chat`),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", {
        name: `Remove access for ${invited.email}`,
      }),
    ).toHaveCount(0);
    await reader.reload();
    await expect(
      reader.getByRole("heading", { name: "This chat isn't available" }),
    ).toBeVisible();
    await expect(reader.locator("body")).not.toContainText(
      `Short lived ${tag}`,
    );

    // Public, then stopped: the old link is dead for a signed-out visitor.
    expect(await makePublic(page, chatId, dialog)).toBe(link);
    const visitor = await openPage(anonymous, watcher);
    await visitor.goto(link);
    await expect(conversation(visitor)).toContainText(`Short lived ${tag}`);

    await dialog.getByRole("button", { name: "Stop sharing" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Stop sharing?" });
    await expect(
      confirm.getByText("The link will stop working for everyone."),
    ).toBeVisible();
    await confirm.getByRole("button", { name: "Stop sharing" }).click();
    await expect(page.getByText("Chat is no longer shared")).toBeAttached();
    await expect(copyLinkButton(dialog)).toHaveCount(0);
    await closeDialog(dialog);
    await expect(sharingMarker(page, chatId)).toHaveCount(0);

    await visitor.reload();
    await expect(visitor).toHaveURL(signInFor(shareId));
    await expect(visitor.locator("body")).not.toContainText(
      `Short lived ${tag}`,
    );
    const { rows } = await db.query(
      "select 1 from chat_share where chat_id = $1",
      [chatId],
    );
    expect(rows).toHaveLength(0);
  } finally {
    await invitedContext.close();
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("a public share shows images, names documents without serving them", async ({
  browser,
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const owner = await person(base, "share-files", `Owner ${tag}`);
  await addCookies(page.context(), owner);

  const png = await sharp({
    create: { width: 640, height: 400, channels: 3, background: "#4f7cff" },
  })
    .png()
    .toBuffer();
  await page.goto("/", { waitUntil: "networkidle" });
  await hydrated(page.getByRole("textbox", { name: "Message" }));
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles([
      { name: "chart.png", mimeType: "image/png", buffer: png },
      {
        name: "sales.csv",
        mimeType: "text/csv",
        buffer: await readFile("test-fixtures/attachments/sales.csv"),
      },
    ]);
  await expect(page.locator('[data-attachment="chart.png"]')).toContainText(
    "Image ·",
    { timeout: 30_000 },
  );
  await expect(page.locator('[data-attachment="sales.csv"]')).toContainText(
    "CSV ·",
  );
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(`Files ${tag}`);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  await expect(assistant(page).last()).not.toHaveAttribute(
    "data-status",
    "streaming",
    { timeout: 60_000 },
  );
  await waitForIdle(db, chatId);
  const { rows: attachments } = await db.query<{ id: string }>(
    "select id from attachment where user_id = $1",
    [owner.userId],
  );
  expect(attachments).toHaveLength(2);

  await openOwnChat(page, chatId);
  const dialog = await openShareDialog(page, chatId);
  const link = await makePublic(page, chatId, dialog);
  const shareId = shareIdOf(link);

  const anonymous = await contextFor(browser, base, null);
  try {
    const viewer = await openPage(anonymous, watcher);
    const imageResponse = viewer.waitForResponse((response) =>
      response.url().includes(`/api/share/${shareId}/attachments/`),
    );
    await viewer.goto(link);
    await expect(conversation(viewer)).toContainText(`Files ${tag}`);
    const image = await imageResponse;
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/webp");
    const img = conversation(viewer).locator(
      `img[src*="/api/share/${shareId}/attachments/"]`,
    );
    await expect(img.first()).toBeVisible();
    await expect
      .poll(() =>
        img.first().evaluate((el: HTMLImageElement) => el.naturalWidth),
      )
      .toBeGreaterThan(0);

    // The document is a name, never a link or a download.
    await expect(conversation(viewer)).toContainText("sales.csv");
    await expect(conversation(viewer).locator("a[download]")).toHaveCount(0);
    await expect(
      conversation(viewer).getByRole("link", { name: /sales/ }),
    ).toHaveCount(0);
    const raw = await (await anonymous.request.get(link)).text();
    expect(raw).not.toContain("/api/attachments/");

    // The owner's own attachment URLs stay closed to a signed-out visitor.
    for (const { id } of attachments) {
      const response = await anonymous.request.get(`/api/attachments/${id}`);
      expect(response.status()).not.toBe(200);
    }
    // The document is not served through the share either.
    const imageUrl = image.url();
    for (const { id } of attachments) {
      if (!imageUrl.includes(id)) {
        const document = await anonymous.request.get(
          `/api/share/${shareId}/attachments/${id}`,
        );
        expect(document.status()).toBe(404);
      }
    }

    // Stopped: the share's image is gone too.
    await dialog.getByRole("button", { name: "Stop sharing" }).click();
    await page
      .getByRole("alertdialog", { name: "Stop sharing?" })
      .getByRole("button", { name: "Stop sharing" })
      .click();
    await expect(page.getByText("Chat is no longer shared")).toBeVisible();
    expect((await anonymous.request.get(imageUrl)).status()).toBe(404);
  } finally {
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});

test("a chat can't be shared while an answer is being written", async ({
  page,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  watcher.watch(page);
  const tag = crypto.randomUUID().slice(0, 8);
  const owner = await person(base, "share-busy", `Owner ${tag}`);
  await addCookies(page.context(), owner);

  await page.goto("/", { waitUntil: "networkidle" });

  await hydrated(page.getByRole("textbox", { name: "Message" }));
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill(`Take your time ${tag} mock:slow`);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = new URL(page.url()).pathname.split("/").at(-1) ?? "";
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "streaming",
  );

  try {
    const dialog = await openShareDialog(page, chatId);
    const busy = "Wait for the answer to finish, then share.";
    await chooseAccess(dialog, "Anyone with the link");
    await expect(page.getByText(busy).first()).toBeVisible();
    await expect(accessSelect(dialog)).toHaveText(/Only invited people/);
    await expect(copyLinkButton(dialog)).toHaveCount(0);

    await dialog
      .getByRole("textbox", { name: "Email addresses to invite" })
      .fill(`e2e-share-busy-${tag}@example.com`);
    await dialog
      .getByRole("textbox", { name: "Email addresses to invite" })
      .press("Enter");
    await dialog.getByRole("button", { name: "Invite", exact: true }).click();
    await expect(dialog.getByText(busy)).toBeVisible();
    await expect(copyLinkButton(dialog)).toHaveCount(0);

    const { rows } = await db.query(
      "select 1 from chat_share where chat_id = $1",
      [chatId],
    );
    expect(rows).toHaveLength(0);
    await closeDialog(dialog);
    await expect(sharingMarker(page, chatId)).toHaveCount(0);
  } finally {
    await new ChatClient(owner).stop(chatId);
    await waitForIdle(db, chatId);
  }

  expect(watcher.problems).toEqual([]);
});

// --- Bengali -----------------------------------------------------------------------------------------

/**
 * Latin words left in `scope`'s text (screen-reader text included) once
 * `allowed` (chat content, names, addresses, the app's name) is taken out: English the sharing
 * screens should not show a Bengali reader. Parts matching `skip` (the
 * conversation itself) are left out.
 */
async function englishIn(
  scope: Locator,
  allowed: readonly string[],
  skip = "ol",
): Promise<string[]> {
  let text = await scope.evaluate((node, selector) => {
    const copy = node.cloneNode(true) as HTMLElement;
    for (const left of copy.querySelectorAll(selector)) {
      left.remove();
    }
    // Screen-reader text counts too; scripts and styles do not.
    return ` ${copy.textContent ?? ""} `;
  }, `${skip}, script, style, template`);
  for (const value of [...allowed].sort((a, b) => b.length - a.length)) {
    text = text.split(value).join(" ");
  }
  // Bengali times keep CLDR's "AM"/"PM" (`bn-BD`, like every time in the app).
  return (text.match(/[A-Za-z]{2,}/g) ?? []).filter(
    (word) => word !== "AM" && word !== "PM",
  );
}

const SITE_NAME = "Next AI Boilerplate";

test("in Bengali: the share dialog, the invitation, the shared page and Shared with me", async ({
  browser,
  baseURL: configuredBase,
}) => {
  const base = configuredBase ?? "";
  const watcher = consoleWatcher();
  const tag = crypto.randomUUID().slice(0, 8);
  const ownerName = `Owner ${tag}`;
  const owner = await person(base, "share-bn-owner", ownerName);
  const reader = await signIn(db, base, "share-bn-reader");
  const stranger = await signIn(db, base, "share-bn-stranger");
  for (const account of [owner, reader, stranger]) {
    await db.query(`update "user" set locale = 'bn' where id = $1`, [
      account.userId,
    ]);
  }
  const chatId = await chatWith(owner, `Bengali share ${tag} mock:markdown`);
  const titleRow = await db.query<{ title: string | null }>(
    "select title from chat where id = $1",
    [chatId],
  );
  const title = titleRow.rows[0]?.title ?? "";

  const bengali = async (session: Session | null) => {
    const context = await browser.newContext({
      baseURL: base,
      locale: "bn-BD",
    });
    if (session) {
      await addCookies(context, session);
    }
    // Sign-in left the account's language then (English) in the jar.
    await context.addCookies([{ name: "app_locale", value: "bn", url: base }]);
    return context;
  };
  const ownerContext = await bengali(owner);
  const readerContext = await bengali(reader);
  const strangerContext = await bengali(stranger);
  const anonymous = await bengali(null);
  try {
    // The owner's dialog.
    const page = await openPage(ownerContext, watcher);
    await page.goto(`/chat/${chatId}`, { waitUntil: "networkidle" });
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await expect(chatRow(page, chatId)).toBeVisible();
    await hydrated(page.locator('main [data-role="assistant"]').last());
    await hydrated(page.getByRole("textbox", { name: "বার্তা" }));
    await chatRow(page, chatId)
      .getByRole("button", { name: /-এর অপশন$/ })
      .click();
    await page.getByRole("menuitem", { name: /^শেয়ার করুন/ }).click();
    const dialog = page.getByRole("dialog", { name: /শেয়ার করুন$/ });
    const send = dialog.getByRole("button", { name: "আমন্ত্রণ", exact: true });
    await expect(send).toBeVisible();
    expect(await englishIn(dialog, [title])).toEqual([]);

    // A local check, worded in Bengali.
    const field = dialog.getByRole("textbox", {
      name: "যাদের আমন্ত্রণ জানাবেন তাদের ইমেইল ঠিকানা",
    });
    await field.fill("not-an-address");
    await send.click();
    await expect(
      dialog.getByText("চিহ্নিত ঠিকানাটি ঠিক করুন বা সরিয়ে দিন।"),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "not-an-address সরিয়ে দিন" })
      .click();

    await field.fill(reader.email);
    await send.click();
    await expect(
      dialog.getByRole("button", {
        name: `${reader.email}-এর অ্যাক্সেস সরিয়ে দিন`,
      }),
    ).toBeVisible();
    await expect(page.getByText("১ জনকে আমন্ত্রণ পাঠানো হয়েছে")).toBeAttached();
    expect(await englishIn(dialog, [title, reader.email])).toEqual([]);
    await ownerContext.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: new URL(base).origin,
    });
    await dialog.getByRole("button", { name: "লিংক কপি করুন" }).click();
    await expect(
      dialog.getByRole("button", { name: "কপি হয়েছে" }),
    ).toBeVisible();
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(SHARE_PATH);
    const shareId = shareIdOf(link);

    // The invitation, in the reader's account language.
    const mail = await mailTo(reader.email, /আপনার সঙ্গে একটি চ্যাট শেয়ার করেছেন$/);
    expect(mail).toContain(`/share/${shareId}`);
    expect(mail).toContain("চ্যাটটি খুলতে এই ইমেইল ঠিকানা দিয়ে");

    // Signed in without access: the unavailable page, in Bengali.
    const outsider = await openPage(strangerContext, watcher);
    await outsider.goto(`/share/${shareId}`);
    await expect(
      outsider.getByRole("heading", { name: "এই চ্যাটটি দেখা যাচ্ছে না" }),
    ).toBeVisible();
    expect(await englishIn(outsider.locator("main"), [stranger.email])).toEqual(
      [],
    );

    // Signed out, invite only: sign-in with the Bengali notice.
    const visitor = await openPage(anonymous, watcher);
    await visitor.goto(`/share/${shareId}`);
    await expect(visitor).toHaveURL(signInFor(shareId));
    await expect(
      visitor.getByText(
        "যে ইমেইল ঠিকানার সঙ্গে চ্যাটটি শেয়ার করা হয়েছে, সেটি দিয়ে সাইন ইন করুন।",
      ),
    ).toBeVisible();

    // Anyone with the link.
    await dialog
      .getByRole("combobox", { name: "কারা লিংকটি খুলতে পারবেন" })
      .click();
    await page.getByRole("option", { name: "লিংক থাকা যে কেউ" }).click();
    await expect(sharingMarker(page, chatId)).toHaveAttribute(
      "data-sharing",
      "public",
    );
    expect(await englishIn(dialog, [title, reader.email])).toEqual([]);
    await dialog.getByRole("button", { name: "বন্ধ করুন", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Shared with me, with its count in Bengali digits.
    const home = await openPage(readerContext, watcher);
    await home.goto("/", { waitUntil: "networkidle" });
    await hydrated(home.getByRole("textbox", { name: "বার্তা" }));
    const account = home.getByRole("button", { name: /^অ্যাকাউন্ট:/ });
    await expect(account).toHaveAccessibleName(/১টি নতুন শেয়ার করা চ্যাট$/);
    await account.click();
    const item = home.getByRole("menuitem", {
      name: /^শেয়ার করা চ্যাট/,
    });
    await expect(item).toContainText("১");
    await item.click();
    await expect(home).toHaveURL(/\/shared$/);
    await expect(
      home.getByRole("heading", { level: 1, name: "শেয়ার করা চ্যাট" }),
    ).toBeVisible();
    const list = home.locator('[data-slot="shared-with-me"]');
    const row = list.getByRole("link", { name: new RegExp(ownerName) });
    await expect(row.locator('[data-slot="shared-new"]')).toHaveText("নতুন");
    expect(await englishIn(list, [title, ownerName])).toEqual([]);
    await row.click();

    // The shared page, as the invited reader.
    await expect(home).toHaveURL(new RegExp(`/share/${shareId}$`));
    await expect(home.getByRole("list", { name: "কথোপকথন" })).toContainText(
      `Bengali share ${tag}`,
    );
    await expect(home.getByText(`${ownerName} শেয়ার করেছেন ·`)).toBeVisible();
    // Loaded on its own: after the client-side navigation the app's page
    // is still in the document, hidden.
    await home.reload();
    await expect(home.getByText(`${ownerName} শেয়ার করেছেন ·`)).toBeVisible();
    expect(
      await englishIn(home.locator("body"), [title, ownerName, SITE_NAME]),
    ).toEqual([]);

    // Signed out, now public.
    await visitor.goto(`/share/${shareId}`);
    await expect(visitor.getByRole("link", { name: "সাইন ইন" })).toBeVisible();
    expect(
      await englishIn(visitor.locator("body"), [title, SITE_NAME]),
    ).toEqual([]);

    // The owner's own view.
    await page.goto(`/share/${shareId}`);
    await expect(page.getByText("আপনি শেয়ার করেছেন ·")).toBeVisible();
    await expect(page.getByRole("link", { name: "চ্যাট খুলুন" })).toBeVisible();
    expect(await englishIn(page.locator("body"), [title, SITE_NAME])).toEqual(
      [],
    );
  } finally {
    await ownerContext.close();
    await readerContext.close();
    await strangerContext.close();
    await anonymous.close();
  }

  expect(watcher.problems).toEqual([]);
});
