import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import type { Client } from "pg";
import { letTimePass } from "./admin-helpers.mts";
import {
  database,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The signed-in app renders from the browser's local replica
 * (src/lib/sync/client/): switching chats asks the server for nothing,
 * edits apply at once and wait out an offline spell, other tabs and
 * devices follow within seconds, signing out leaves nothing on the device,
 * and without IndexedDB everything still works from memory.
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
      !turnstileFrameNotLoaded(message) &&
      // Going offline on purpose: the browser reports the failed requests.
      !message.text().includes("ERR_INTERNET_DISCONNECTED")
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

async function contextFor(browser: Browser, session: Session) {
  const context = await browser.newContext();
  await addSessionCookies(context, session);
  return context;
}

/** A chat with a few messages, written straight to the database. */
async function seedChat(userId: string, title: string, words: string) {
  const chatId = crypto.randomUUID();
  const ids = [crypto.randomUUID(), crypto.randomUUID()];
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  await db.query(
    `insert into message (id, chat_id, parent_id, role, parts, status)
     values ($1, $3, null, 'user', $4, 'completed'),
            ($2, $3, $1, 'assistant', $5, 'completed')`,
    [
      ids[0],
      ids[1],
      chatId,
      JSON.stringify([{ type: "text", text: `Question about ${words}` }]),
      JSON.stringify([{ type: "text", text: `Answer about ${words}` }]),
    ],
  );
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    ids[1],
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

/** Both chats' content is on the device (opened once, written to disk). */
async function openBoth(
  page: Page,
  first: { id: string; title: string; words: string },
  second: { id: string; title: string; words: string },
) {
  await page.goto(`/chat/${first.id}`);
  await expect(assistant(page)).toContainText(`Answer about ${first.words}`);
  await chatLink(page, second.title).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${second.id}$`));
  await expect(assistant(page)).toContainText(`Answer about ${second.words}`);
  // The disk writes are queued behind the fetch: give them a moment.
  await letTimePass(page, 500);
}

async function twoChats(userId: string, label: string) {
  const first = {
    title: `${label} alpha`,
    words: `${label} apples`,
    id: "",
  };
  const second = {
    title: `${label} beta`,
    words: `${label} bananas`,
    id: "",
  };
  first.id = await seedChat(userId, first.title, first.words);
  second.id = await seedChat(userId, second.title, second.words);
  return { first, second };
}

test("an opened chat opens again offline, from the device", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "replica-offline");
  await addSessionCookies(page.context(), session);
  const { first, second } = await twoChats(session.userId, "Offline");
  await openBoth(page, first, second);

  await page.context().setOffline(true);
  await chatLink(page, first.title).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${first.id}$`));
  await expect(assistant(page)).toContainText(`Answer about ${first.words}`);
  await chatLink(page, second.title).click();
  await expect(assistant(page)).toContainText(`Answer about ${second.words}`);
  // Nothing can be sent while offline.
  await composer(page).fill("Hello?");
  // (The chat left a moment ago is kept, hidden, with its own composer.)
  await expect(
    page.getByText("You're offline").filter({ visible: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeDisabled();
  await page.context().setOffline(false);
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled({
    timeout: 15_000,
  });
  expect(problems).toEqual([]);
});

test("switching between chats on the device asks the server for no page", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "replica-requests");
  await addSessionCookies(page.context(), session);
  const { first, second } = await twoChats(session.userId, "Requests");
  await openBoth(page, first, second);

  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    const page =
      request.resourceType() === "document" ||
      url.searchParams.has("_rsc") ||
      request.headers().rsc !== undefined;
    if (
      page ||
      !(url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/"))
    ) {
      requests.push(`${request.method()} ${url.pathname}${url.search}`);
    }
  });
  for (const chat of [first, second, first, second]) {
    await chatLink(page, chat.title).click();
    await expect(page).toHaveURL(new RegExp(`/chat/${chat.id}$`));
    await expect(assistant(page)).toContainText(`Answer about ${chat.words}`);
  }
  // Back and forward are shallow too.
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/chat/${first.id}$`));
  await expect(assistant(page)).toContainText(`Answer about ${first.words}`);
  await page.goForward();
  await expect(assistant(page)).toContainText(`Answer about ${second.words}`);
  await letTimePass(page, 500);
  expect(requests).toEqual([]);
});

test("a rename made offline shows at once and reaches another device", async ({
  page,
  browser,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "replica-rename");
  await addSessionCookies(page.context(), session);
  const chatId = await seedChat(session.userId, "Before rename", "renames");
  const other = await contextFor(browser, session);
  const otherPage = await other.newPage();
  // The other device listens for changes (its hint stream is open).
  const listening = otherPage.waitForRequest(/\/api\/sync\/events/);
  await otherPage.goto("/");
  await expect(chatLink(otherPage, "Before rename")).toBeVisible();
  await listening;

  await page.goto(`/chat/${chatId}`);
  await expect(assistant(page)).toContainText("Answer about renames");
  await page.context().setOffline(true);
  await sidebar(page)
    .getByRole("button", { name: "Options for Before rename" })
    .click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const field = page.getByRole("textbox", { name: "Chat title" });
  await field.fill("Renamed offline");
  await field.press("Enter");
  await expect(chatLink(page, "Renamed offline")).toBeVisible();
  await page.context().setOffline(false);

  await expect(chatLink(otherPage, "Renamed offline")).toBeVisible({
    timeout: 15_000,
  });
  await expect(chatLink(page, "Renamed offline")).toBeVisible();
  const { rows } = await db.query<{ title: string }>(
    "select title from chat where id = $1",
    [chatId],
  );
  expect(rows[0]?.title).toBe("Renamed offline");
  await other.close();
  expect(problems).toEqual([]);
});

test("a chat created or deleted on one device shows on another without a reload", async ({
  page,
  browser,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "replica-devices");
  await addSessionCookies(page.context(), session);
  const other = await contextFor(browser, session);
  const otherPage = await other.newPage();
  const listening = otherPage.waitForRequest(/\/api\/sync\/events/);
  await otherPage.goto("/");
  await listening;

  await page.goto("/");
  await composer(page).fill("Devices in step");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  const chatId = page.url().split("/chat/")[1] ?? "";
  await expect(
    otherPage.locator(`[data-chat-id="${chatId}"]`).first(),
  ).toBeVisible({ timeout: 5000 });

  await sidebar(page)
    .locator(`[data-chat-id="${chatId}"]`)
    .getByRole("button", { name: /^Options for/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(otherPage.locator(`[data-chat-id="${chatId}"]`)).toHaveCount(0, {
    timeout: 5000,
  });
  await other.close();
});

test("signing out leaves nothing of the account on the device", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "replica-signout");
  await addSessionCookies(page.context(), session);
  const { first, second } = await twoChats(session.userId, "Private");
  await openBoth(page, first, second);
  await composer(page).fill("An unsent secret");
  // The draft is kept as it is typed.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some((key) => key.startsWith("chat-draft:")),
      ),
    )
    .toBe(true);

  await page.getByRole("button", { name: /^Account: / }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/, { timeout: 20_000 });
  const left = await page.evaluate(async () => ({
    databases: (await indexedDB.databases())
      .map((entry) => entry.name ?? "")
      .filter((name) => name.startsWith("replica-")),
    keys: Object.keys(localStorage).filter(
      (key) =>
        key.startsWith("chat-draft:") ||
        key === "session-facts" ||
        key.startsWith("replica-"),
    ),
  }));
  expect(left).toEqual({ databases: [], keys: [] });

  const next = await signIn(db, baseURL ?? "", "replica-next");
  await addSessionCookies(page.context(), next);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();
  await letTimePass(page, 1000);
  await expect(sidebar(page).getByText(first.title)).toHaveCount(0);
  await expect(sidebar(page).getByText(second.title)).toHaveCount(0);
  await expect(composer(page)).toHaveValue("");
});

test("without IndexedDB the list, a chat and sending all work", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException("Blocked", "SecurityError");
    };
  });
  const session = await signIn(db, baseURL ?? "", "replica-noidb");
  await addSessionCookies(page.context(), session);
  const chatId = await seedChat(session.userId, "Memory only", "memory");
  await page.goto("/");
  await chatLink(page, "Memory only").click();
  await expect(page).toHaveURL(new RegExp(`/chat/${chatId}$`));
  await expect(assistant(page)).toContainText("Answer about memory");
  await composer(page).fill("And now?");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await composer(page).press("Enter");
  await expect(assistant(page)).toHaveCount(2);
  await expect(assistant(page).last()).not.toHaveAttribute(
    "data-status",
    "streaming",
    { timeout: 60_000 },
  );
  expect(problems).toEqual([]);
});

test("a reload with the chat on the device shows the conversation", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "replica-reload");
  await addSessionCookies(page.context(), session);
  const { first, second } = await twoChats(session.userId, "Reload");
  await openBoth(page, first, second);
  await page.reload();
  await expect(assistant(page)).toContainText(`Answer about ${second.words}`);
  await expect(chatLink(page, first.title)).toBeVisible();
});

test("a copy that names a retired model opens on its successor", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "replica-retired");
  await addSessionCookies(page.context(), session);
  const { first, second } = await twoChats(session.userId, "Retired");
  await openBoth(page, first, second);
  // As stored before the model was retired: nothing has changed on the
  // server since, so the next pull does not send the chat again.
  const renamed = await page.evaluate(async (userId) => {
    const idb = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(`replica-${userId}`);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = idb.transaction(["chats", "bodies"], "readwrite");
    let count = 0;
    for (const name of ["chats", "bodies"]) {
      const store = tx.objectStore(name);
      const all = store.getAll();
      all.onsuccess = () => {
        for (const row of all.result) {
          (row.chat ?? row).modelId = "claude-opus-5-5";
          store.put(row);
          count += 1;
        }
      };
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    idb.close();
    return count;
  }, session.userId);
  expect(renamed).toBe(4);

  await page.goto(`/chat/${first.id}`);
  await expect(assistant(page)).toContainText(`Answer about ${first.words}`);
  await expect(
    page
      .locator('[data-slot="model-selector-trigger"]')
      .filter({ visible: true }),
  ).toContainText("Opus 5.6");
  await composer(page).fill("Go on");
  await composer(page).press("Enter");
  await expect(assistant(page)).toHaveCount(2);
  expect(problems).toEqual([]);
});
