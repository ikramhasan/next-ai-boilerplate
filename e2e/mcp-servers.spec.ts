import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import type { Client } from "pg";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * A user's own MCP servers, in a real browser, against the scripted server
 * (`e2e/mcp-server.mts`) and the mock model (`mock:server:<tool>`): adding
 * one, signing in at one, approving a call and letting a tool run without
 * asking, answering a server's form, and what a shared chat shows of it.
 * What the server must never do to us is in integration/mcp-servers.test.ts.
 */

test.setTimeout(120_000);

/** Beside the app's port, as in playwright.config.ts. */
const serverOrigin = (baseURL: string | undefined) =>
  `http://127.0.0.1:${Number(new URL(baseURL ?? "").port) - 2}`;

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

async function addCookies(context: BrowserContext, session: Session) {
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

async function signedIn(page: Page, baseURL: string | undefined) {
  const session = await signIn(db, baseURL ?? "", "mcp");
  await addCookies(page.context(), session);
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

/** React has taken the element over: a click on it does something. */
async function hydrated(element: Locator) {
  await expect
    .poll(() =>
      element.evaluate((node) =>
        Object.keys(node).some((key) => key.startsWith("__reactFiber")),
      ),
    )
    .toBe(true);
}

const dialog = (page: Page) => page.getByRole("dialog");
const tray = (page: Page) => page.locator('[data-slot="composer-tray"]');
const request = (page: Page) =>
  tray(page).locator('[data-slot="approval-request"]');
const answer = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true }).last();

async function openAddDialog(page: Page) {
  await page.goto("/connections");
  const add = page.getByRole("button", { name: "Add server" });
  await hydrated(add);
  await add.click();
}

/** Add the scripted server at `path`; ends on its own page. */
async function addServer(
  page: Page,
  baseURL: string | undefined,
  path: string,
  { name = "Notes", key }: { name?: string; key?: string } = {},
) {
  await openAddDialog(page);
  await dialog(page)
    .getByLabel("Address")
    .fill(`${serverOrigin(baseURL)}${path}`);
  await dialog(page).getByRole("button", { name: "Advanced" }).click();
  await dialog(page).getByLabel("Name", { exact: true }).fill(name);
  if (key) {
    await dialog(page).getByRole("button", { name: "Add header" }).click();
    await dialog(page).getByLabel("Header name").fill("X-API-Key");
    await dialog(page).getByLabel("Header value").fill(key);
  }
  await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(page).toHaveURL(/\/connections\/servers\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

async function startChat(page: Page, text: string) {
  await page.goto("/");
  const composer = page.getByRole("textbox", { name: "Message" });
  await hydrated(composer);
  await composer.fill(text);
  await composer.press("Enter");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
}

const toolRow = (page: Page, tool: string) =>
  page.locator(`[data-slot="mcp-tool"][data-tool="${tool}"]`);

test("add a server with a header: its tools show, its key never comes back", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/key", { key: "open-sesame" });
  await expect(toolRow(page, "echo")).toContainText("Echo");
  await expect(toolRow(page, "echo")).toContainText("Read-only");
  // Hidden characters in a description are gone.
  await expect(toolRow(page, "echo")).toContainText("Say something back.");

  await page.getByRole("button", { name: "Options for Notes" }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  const value = dialog(page).getByLabel("Header value");
  await expect(value).toHaveValue("");
  await expect(value).toHaveAttribute("placeholder", "Saved");
  expect(await page.content()).not.toContain("open-sesame");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(toolRow(page, "echo")).toBeVisible();

  await page.getByRole("button", { name: "Options for Notes" }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Remove" })
    .click();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(page.locator('[data-slot="mcp-server"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("a private address is refused in words", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await openAddDialog(page);
  await dialog(page).getByLabel("Address").fill("https://169.254.169.254/");
  await dialog(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator('[data-slot="mcp-obstacle"]')).toContainText(
    "This address leads to a private network",
  );
});

test("sign in at a server, then use it", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/oauth");
  const obstacle = page.locator('[data-slot="mcp-obstacle"]');
  await expect(obstacle).toContainText("Sign in to use this server");
  await obstacle.getByRole("button", { name: "Sign in" }).click();
  // The server's page sends the browser straight back.
  await expect(page).toHaveURL(
    /\/connections\/servers\/[0-9a-f-]+\?signin=done$/,
  );
  await expect(toolRow(page, "echo")).toBeVisible();
  await expect(obstacle).toHaveCount(0);
});

test("a call asks first, then runs; an allowed tool no longer asks", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  await startChat(page, "Note this mock:server:create_note");
  await expect(request(page)).toContainText("Run “Create note” on Notes?");
  await expect(request(page)).toContainText("Milk and bread");
  await expect(request(page)).toContainText("127.0.0.1");
  await request(page)
    .getByRole("checkbox", { name: "Always allow this tool" })
    .click();
  await request(page).getByRole("button", { name: "Run" }).click();
  await expect(answer(page)).toContainText("Your server answered (done)");
  await expect(answer(page)).toContainText("Ran “Create note” on Notes");

  await startChat(page, "Again mock:server:create_note");
  await expect(answer(page)).toContainText("Your server answered (done)");
  await expect(request(page)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("every tool is allowed at once, and asks again the same way", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  const all = page.getByRole("switch", { name: "Always allow all" });
  const tools = page.locator('[data-slot="mcp-tool"]').getByRole("switch");
  const allowed = page
    .locator('[data-slot="mcp-tool"]')
    .getByRole("switch", { checked: true });
  const count = await tools.count();
  expect(count).toBeGreaterThan(1);
  await expect(all).not.toBeChecked();
  await hydrated(all);
  await all.click();
  await expect(allowed).toHaveCount(count);

  await startChat(page, "Write it mock:server:create_note");
  await expect(answer(page)).toContainText("Your server answered (done)");
  await expect(request(page)).toHaveCount(0);

  await page.goto("/connections");
  await page.locator('[data-slot="mcp-server"]').getByRole("link").click();
  await expect(all).toBeChecked();
  // One tool that asks: not all of them are allowed any more.
  await toolRow(page, "echo").getByRole("switch").click();
  await expect(all).not.toBeChecked();
  await all.click();
  await expect(allowed).toHaveCount(count);
  await all.click();
  await expect(allowed).toHaveCount(0);
  await expect(all).not.toBeChecked();
  expect(problems).toEqual([]);
});

test("a declined call never reaches the server", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  await startChat(page, "Try mock:server:echo");
  await request(page).getByRole("button", { name: "Decline" }).click();
  await expect(answer(page)).toContainText("I left your server alone");
  await expect(answer(page)).toContainText("Didn't run “Echo” on Notes");
});

for (const path of ["/modern", "/legacy"]) {
  test(`a server's question is answered in the tray (${path.slice(1)})`, async ({
    page,
    baseURL,
  }) => {
    await signedIn(page, baseURL);
    await addServer(page, baseURL, path);
    await startChat(page, "Dinner mock:server:book_table");
    await request(page).getByRole("button", { name: "Run" }).click();
    const question = tray(page).locator('[data-slot="server-request"]');
    await expect(question).toContainText("Notes asks");
    await expect(question).toContainText("When should I book it?");
    await question.getByRole("button", { name: "Send" }).click();
    await expect(question.getByText("Enter a value.")).toHaveCount(2);

    // The question outlives a reload.
    await page.reload();
    await question.getByLabel("Guests").fill("4");
    await question.getByLabel("Day").selectOption({ label: "Saturday" });
    await question.getByRole("button", { name: "Send" }).click();
    await expect(answer(page)).toContainText("Your server answered (done)");
    await expect(answer(page)).toContainText('"guests":4');
    await expect(question).toHaveCount(0);
  });
}

test("stop ends a call that waits for the user", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  await startChat(page, "Link it mock:server:link_account");
  await request(page).getByRole("button", { name: "Run" }).click();
  const question = tray(page).locator('[data-slot="server-request"]');
  await expect(question.locator('[data-slot="server-request-url"]')).toHaveText(
    "https://accounts.example.com/link?for=you",
  );
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(answer(page)).not.toHaveAttribute("data-status", "streaming");
  await expect(question).toHaveCount(0);
});

test("a long task and a picture come back into the answer", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  for (const tool of ["count_slowly", "build_report", "draw"]) {
    await toolRow(page, tool).getByRole("switch").click();
    await expect(toolRow(page, tool).getByRole("switch")).toBeChecked();
  }
  await startChat(page, "Count mock:server:count_slowly");
  // How far the server says it is.
  await expect(answer(page).getByText(/^\d+%$/)).toBeVisible();
  await expect(answer(page)).toContainText("Counted to 5.");
  await startChat(page, "Report mock:server:build_report");
  await expect(answer(page)).toContainText("The report is ready.", {
    timeout: 60_000,
  });
  await startChat(page, "Draw mock:server:draw");
  await expect(answer(page).getByRole("img", { name: "image" })).toBeVisible();
});

test("a prompt goes into a new chat's draft", async ({ page, baseURL }) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern");
  await page.getByRole("button", { name: "Use Weekly summary" }).click();
  await dialog(page).getByLabel("team").fill("design");
  await dialog(page).getByRole("button", { name: "Use in a new chat" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue(
    "Sum up the week of the design team.",
  );
});

test("a chat that needs a sign-in offers it, then goes on", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/oauth", { name: "Tracker" });
  const signInButton = page
    .locator('[data-slot="mcp-obstacle"]')
    .getByRole("button", { name: "Sign in" });
  await signInButton.click();
  await toolRow(page, "echo").getByRole("switch").click();
  await expect(toolRow(page, "echo").getByRole("switch")).toBeChecked();
  await page.getByRole("button", { name: "Options for Tracker" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(signInButton).toBeVisible();

  await startChat(page, "Try mock:server:echo");
  const offer = tray(page).locator('[data-slot="server-sign-in"]');
  await expect(offer).toContainText("Sign in to Tracker");
  const opened = page.waitForEvent("popup");
  await offer.getByRole("link", { name: "Sign in" }).click();
  const tab = await opened;
  await tab
    .locator('[data-slot="mcp-obstacle"]')
    .getByRole("button", { name: "Sign in" })
    .click();
  await expect(tab).toHaveURL(/signin=done$/);
  // The other tab says so; the chat need not be looked at first.
  await expect(offer).toContainText("Tracker is ready");
  await tab.close();
  await offer.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("I've signed in to Tracker.")).toBeVisible();
  await expect(offer).toHaveCount(0);
});

test("a shared chat says only that a connected tool was used", async ({
  page,
  baseURL,
  browser,
}) => {
  await signedIn(page, baseURL);
  await addServer(page, baseURL, "/modern", { name: "Secret Desk" });
  await startChat(page, "Note this mock:server:create_note");
  await request(page).getByRole("button", { name: "Run" }).click();
  await expect(answer(page)).toContainText("Your server answered (done)");
  await expect(answer(page)).not.toHaveAttribute("data-status", "streaming");
  const chatId = new URL(page.url()).pathname.split("/").at(-1);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id, is_public)
     select id, user_id, selected_leaf_id, true from chat where id = $1
     returning id`,
    [chatId],
  );
  const visitor = await browser.newContext({ baseURL });
  const shared = await visitor.newPage();
  await shared.goto(`/share/${rows[0]?.id}`);
  await expect(shared.getByText("Used a connected tool")).toBeVisible();
  const html = await shared.content();
  for (const secret of [
    "Secret Desk",
    "Milk and bread",
    new URL(serverOrigin(baseURL)).host,
  ]) {
    expect(html).not.toContain(secret);
  }
  await visitor.close();
});
