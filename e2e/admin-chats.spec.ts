import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import sharp from "sharp";
import { ADMIN_READY, addCookies, letTimePass } from "./admin-helpers.mts";
import {
  type AdminSession,
  ChatClient,
  database,
  type Session,
  type StreamResult,
  signIn,
  signInAdmin,
  userMessage,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Admins reading a user's chats, against the production build: from the
 * user's page to their list and one chat, the conversation as they see it
 * (text, an image and a document from the admin routes, versions), with
 * nothing that acts; the audit log showing the reads; the owner's chat
 * left as it was; and the ordinary 404 for everyone else, pages and
 * routes alike.
 */

test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;
let owner: Session;
let outsider: Session;
/** The owner's chat: a markdown answer with two files, then two versions. */
const seeded = {
  chatId: "",
  firstAnswer: "",
  secondAnswer: "",
  imageId: "",
  documentId: "",
};

function messageIdOf(result: StreamResult): string {
  return result.headers.get("x-message-id") ?? "";
}

test.beforeAll(async ({ baseURL }) => {
  // Three accounts and three answers: `test.setTimeout` above is for tests
  // only, and the default 30 s is too close on a busy machine.
  test.setTimeout(120_000);
  const base = baseURL ?? "";
  db = await database();
  admin = await signInAdmin(db, base, "chats-admin");
  owner = await signIn(db, base, "chats-owner");
  outsider = await signIn(db, base, "chats-outsider");
  const chat = new ChatClient(owner);
  const png = await sharp({
    create: { width: 320, height: 200, channels: 3, background: "#4f7cff" },
  })
    .png()
    .toBuffer();
  const image = await chat.upload(new Uint8Array(png), "diagram.png");
  const document = await chat.upload(
    new TextEncoder().encode("name,amount\nAda,12\n"),
    "budget.csv",
  );
  seeded.imageId = image.id;
  seeded.documentId = document.id;
  seeded.chatId = crypto.randomUUID();
  const first = await chat.post({
    id: seeded.chatId,
    trigger: "submit-message",
    message: userMessage(
      "Here is my plan mock:markdown",
      [image, document].map((file) => ({
        type: "file",
        mediaType: file.mediaType,
        filename: file.filename,
        url: file.url,
      })),
    ),
  });
  expect(first.status).toBe(200);
  seeded.firstAnswer = messageIdOf(first);
  await waitForIdle(db, seeded.chatId);
  const second = await chat.send(seeded.chatId, "Tell me something mock:long");
  seeded.secondAnswer = messageIdOf(second);
  await waitForIdle(db, seeded.chatId);
  const again = await chat.post({
    id: seeded.chatId,
    trigger: "regenerate-message",
    messageId: seeded.secondAnswer,
  });
  expect(again.status).toBe(200);
  await waitForIdle(db, seeded.chatId);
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

async function ownerChatState() {
  const { rows } = await db.query<{
    selected_leaf_id: string;
    last_read_at: Date | null;
    updated_at: Date;
  }>(
    "select selected_leaf_id, last_read_at, updated_at from chat where id = $1",
    [seeded.chatId],
  );
  return rows[0];
}

async function chatEvents(action: string) {
  const { rows } = await db.query<{ details: { chatId?: string } | null }>(
    "select details from admin_event where actor_user_id = $1 and action = $2 and target_user_id = $3",
    [admin.userId, action, owner.userId],
  );
  return rows;
}

const chatPath = () => `/admin/users/${owner.userId}/chats/${seeded.chatId}`;
const apiBase = () => `/api/admin/users/${owner.userId}/chats/${seeded.chatId}`;

test("an admin reads a user's chat, read-only, and it is recorded", async ({
  browser,
}) => {
  const before = await ownerChatState();
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);

  // The user's page shows a count only, and opening it records nothing.
  await page.goto(`/admin/users/${owner.userId}`, ADMIN_READY);
  const link = page.getByTestId("admin-user-chats-link");
  await expect(link).toContainText("Chats");
  await link.hover();
  expect(await chatEvents("chat.list")).toEqual([]);
  await expect(page.getByText("Here is my plan")).toHaveCount(0);

  // The list: titles, and a `chat.list` row.
  await link.click();
  await expect(page).toHaveURL(
    new RegExp(`/admin/users/${owner.userId}/chats$`),
  );
  const rows = page.getByTestId("admin-chat-row");
  await expect(rows).toHaveCount(1);
  expect(await chatEvents("chat.list")).toHaveLength(1);
  // Hovering a chat (prefetch) does not open it.
  await rows.first().getByRole("link").hover();
  await letTimePass(page, 500);
  expect(await chatEvents("chat.view")).toEqual([]);

  // The chat: the read-only note, the text, the files, the versions.
  await rows.first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`${chatPath()}$`));
  await expect(page.getByRole("note")).toContainText("A read-only view of");
  await expect(page.getByRole("note")).toContainText(
    "Opening it was recorded in the audit log.",
  );
  await expect(
    page.getByRole("heading", { name: "Comparing the options" }),
  ).toBeVisible();
  await expect(page.getByText("Here is my plan mock:markdown")).toBeVisible();
  const events = await chatEvents("chat.view");
  expect(events).toEqual([{ details: { chatId: seeded.chatId } }]);

  // Nothing acts: no composer, no regenerate, no retry, no send.
  await expect(page.locator("textarea")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Regenerate" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Send/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Retry/ })).toHaveCount(0);

  // The image comes from the admin route and loads.
  const image = page.locator(`img[src^="${apiBase()}/attachments/"]`).first();
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element) => (element as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  // The document is a download from the admin route.
  const documentLink = page.locator(
    `a[href="${apiBase()}/attachments/${seeded.documentId}"]`,
  );
  await expect(documentLink).toBeVisible();
  const download = await page.request.get(
    `${apiBase()}/attachments/${seeded.documentId}`,
  );
  expect(download.status()).toBe(200);
  expect(download.headers()["content-disposition"]).toMatch(/^attachment;/);
  expect(download.headers()["cache-control"]).toBe("private, no-store");
  expect(download.headers()["x-content-type-options"]).toBe("nosniff");
  // The uploads' policy, not the app's (`next.config.ts` repeats it here).
  expect(download.headers()["content-security-policy"]).toBe(
    "default-src 'none'; sandbox",
  );
  expect(await download.text()).toContain("Ada,12");

  // Versions: switching sets `?message=`, never the owner's selection.
  const versions = page.getByRole("group", { name: "Response version" });
  await expect(versions).toContainText("2/2");
  await versions.getByRole("button", { name: "Previous version" }).click();
  await expect(page).toHaveURL(new RegExp(`message=${seeded.secondAnswer}`));
  await expect(versions).toContainText("1/2");
  await expect(page.locator(`#message-${seeded.secondAnswer}`)).toBeVisible();

  // The same chat again inside the window: still one row.
  expect(await chatEvents("chat.view")).toHaveLength(1);

  // The owner's chat is as it was.
  expect(await ownerChatState()).toEqual(before);

  // The audit log says it, and links to the chat.
  await page.goto(
    `/admin/audit?action=chat.view&target=${owner.userId}`,
    ADMIN_READY,
  );
  const viewed = page.locator("p", { hasText: "opened a chat of" });
  await expect(viewed).toHaveCount(1);
  await expect(viewed).toContainText(admin.email);
  await expect(viewed).toContainText(owner.email);
  await expect(viewed.getByRole("link", { name: "a chat" })).toHaveAttribute(
    "href",
    chatPath(),
  );
  await page.goto(
    `/admin/audit?action=chat.list&target=${owner.userId}`,
    ADMIN_READY,
  );
  const listed = page.locator("p", { hasText: "’s chat list" });
  await expect(listed).toHaveCount(1);
  await expect(listed).toContainText(`${owner.email}’s chat list`);

  expect(problems).toEqual([]);
  await context.close();
});

test("a deep link shows the branch through a message and marks it", async ({
  browser,
}) => {
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  // Not `networkidle`: the mark lasts a few seconds from hydration.
  await page.goto(`${chatPath()}?message=${seeded.firstAnswer}`);
  const marked = page.locator(`#message-${seeded.firstAnswer}`);
  await expect(marked).toHaveAttribute("data-marked", "true");
  await expect(marked).toBeInViewport();
  // The mark fades: it is not left on.
  await expect(page.locator("li[data-marked]")).toHaveCount(0, {
    timeout: 6_000,
  });
  // A message of another chat is the owner's selected version, unmarked.
  await page.goto(`${chatPath()}?message=${crypto.randomUUID()}`, ADMIN_READY);
  await expect(page.locator("li[data-marked]")).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Response version" }),
  ).toContainText("2/2");
  expect(problems).toEqual([]);
  await context.close();
});

test("a chat's run details open from the user's list and from the chat, and are recorded", async ({
  browser,
}) => {
  await db.query(
    "delete from admin_event where actor_user_id = $1 and target_user_id = $2",
    [admin.userId, owner.userId],
  );
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto(`/admin/users/${owner.userId}/chats`, ADMIN_READY);
  expect(await chatEvents("chat.view")).toEqual([]);
  await page
    .getByTestId("admin-chat-row")
    .getByRole("button", { name: /^Run details of / })
    .click();
  const details = page.getByRole("dialog", { name: "Run details" });
  // Two messages, and a second version of the last answer.
  const turns = details.locator('[data-slot="run-inspector-turn"]');
  await expect(turns).toHaveCount(3);
  await expect(turns.first()).toContainText("Here is my plan");
  await expect(turns.last()).toContainText("Regenerated");
  // The list stayed; the read is in the audit log without opening the chat.
  await expect(page).toHaveURL(/\/chats$/);
  expect(await chatEvents("chat.view")).toEqual([
    { details: { chatId: seeded.chatId } },
  ]);

  await page.goto(chatPath(), ADMIN_READY);
  await page.getByRole("button", { name: "Run details" }).click();
  await expect(turns).toHaveCount(3);
  expect(problems).toEqual([]);
  await context.close();
});

/** The ordinary 404 of an unknown page or API route. */
async function expectNotFound(
  baseURL: string,
  path: string,
  cookie: string | undefined,
  kind: "page" | "api",
) {
  const response = await fetch(`${baseURL}${path}`, {
    headers: cookie ? { cookie } : {},
    redirect: "manual",
  });
  expect(
    response.status,
    `${path} (${cookie ? "signed in" : "anonymous"})`,
  ).toBe(404);
  const body = await response.text();
  if (kind === "api") {
    expect(JSON.parse(body)).toEqual({ error: "not_found" });
  } else {
    expect(body).not.toContain("read-only view");
    expect(body).not.toContain("Comparing the options");
  }
}

test("everyone else gets the ordinary 404, pages and routes", async ({
  baseURL,
}) => {
  const base = baseURL ?? "";
  const pages = [
    `/admin/users/${owner.userId}/chats`,
    chatPath(),
    `${chatPath()}?message=${seeded.firstAnswer}`,
  ];
  const routes = [
    `${apiBase()}/attachments/${seeded.imageId}`,
    `${apiBase()}/attachments/${seeded.imageId}?variant=thumbnail`,
    `${apiBase()}/attachments/${seeded.documentId}`,
    `${apiBase()}/runs`,
    `${apiBase()}/runs/tools/${crypto.randomUUID()}`,
  ];
  // The owner is not an admin either: their own chat is not served here.
  for (const cookie of [undefined, outsider.cookie, owner.cookie]) {
    for (const path of pages) {
      await expectNotFound(base, path, cookie, "page");
    }
    for (const path of routes) {
      await expectNotFound(base, path, cookie, "api");
    }
  }
  // An admin, with the chat under the wrong user, or another chat's file.
  const wrongUser = `/api/admin/users/${outsider.userId}/chats/${seeded.chatId}`;
  await expectNotFound(
    base,
    `${wrongUser}/attachments/${seeded.imageId}`,
    admin.cookie,
    "api",
  );
  await expectNotFound(base, `${wrongUser}/runs`, admin.cookie, "api");
  await expectNotFound(
    base,
    `/api/admin/users/${owner.userId}/chats/${crypto.randomUUID()}/attachments/${seeded.imageId}`,
    admin.cookie,
    "api",
  );
  // Read-only: the routes answer GET only.
  const post = await fetch(
    `${base}${apiBase()}/attachments/${seeded.imageId}`,
    {
      method: "POST",
      headers: { cookie: admin.cookie, origin: base },
    },
  );
  expect(post.status).toBe(405);
});
