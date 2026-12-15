import { expect, type Frame, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, type Session, signIn } from "./chat-helpers.mts";

/*
 * Connections against the in-process mock provider (COMPOSIO_MOCK=true in
 * playwright.config.ts): the catalogue lists apps with logo, name and
 * description, searches and pages through the URL; connecting goes through
 * the mock's stand-in sign-in page (Allow / Deny) and back; disconnecting
 * asks first. One user never sees another's connection, a hand-made
 * callback URL proves nothing, the connect route refuses anonymous and
 * cross-origin POSTs, the page speaks Bengali, and the permissions setting
 * is saved.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

async function signedIn(
  page: Page,
  baseURL: string | undefined,
  label: string,
) {
  const session = await signIn(db, baseURL ?? "", label);
  await addCookies(page.context(), session);
  return session;
}

// Visible only: while React reveals a streamed <Suspense> boundary its
// content is in the document twice for a moment (once in the hidden
// segment it arrived in).
const card = (page: Page, slug: string) =>
  page
    .locator(`[data-testid="connection-card"][data-slug="${slug}"]`)
    .filter({ visible: true });

const count = (page: Page) => page.locator("p[aria-live]").first();

/**
 * `goto` options for a page whose search box is used at once: wait for the
 * network to settle (React's handlers attached), or text typed before
 * hydration is dropped (the dev server is slow to hydrate).
 */
const HYDRATED = { waitUntil: "networkidle" } as const;

/** Search for an app and wait until its card is listed. */
async function find(page: Page, query: string, slug: string) {
  await page.getByRole("searchbox", { name: "Search apps" }).fill(query);
  await expect(page).toHaveURL(
    new RegExp(`[?&]q=${encodeURIComponent(query).replace(/%20/g, "\\+")}`),
  );
  await expect(card(page, slug)).toBeVisible();
}

/** Connect an app from the catalogue through the mock's sign-in page. */
async function connect(
  page: Page,
  slug: string,
  name: string,
  decision: "Allow" | "Deny",
): Promise<string> {
  // The mock's Allow / Deny is a server action that redirects: the callback
  // page arrives in the action's own response, so there is no request for
  // its URL to wait on. The address bar still passes through it.
  const callback = new Promise<string>((resolve) => {
    const seen = (frame: Frame) => {
      if (
        frame === page.mainFrame() &&
        /\/connections\/callback\?/.test(frame.url())
      ) {
        page.off("framenavigated", seen);
        resolve(frame.url());
      }
    };
    page.on("framenavigated", seen);
  });
  await card(page, slug)
    .getByRole("button", { name: `Connect ${name}` })
    .click();
  await expect(page).toHaveURL(/\/connections\/mock-authorize\?token=/);
  await expect(
    page.getByRole("heading", { name: `Connect ${name}?` }),
  ).toBeVisible();
  // A click before hydration does nothing (the dev server hydrates slowly).
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: decision }).click();
  const url = new URL(await callback);
  return url.searchParams.get("connected_account_id") ?? "";
}

test("the catalogue lists apps with a logo, a name and a description", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "connections-list");
  await page.goto("/connections", HYDRATED);
  await expect(
    page.getByRole("heading", { name: "Connections", level: 1 }),
  ).toBeVisible();
  const gmail = card(page, "gmail");
  await expect(gmail).toBeVisible();
  await expect(gmail.getByRole("heading", { name: "Gmail" })).toBeVisible();
  await expect(gmail).toContainText("email service");
  await expect(gmail.locator("img")).toHaveAttribute(
    "src",
    /^https:\/\/logos\.composio\.dev\//,
  );
  await expect(count(page)).toHaveText(/^1–24 of [\d,]+ apps$/);
  // The account menu links here, and only it: no second link in the sidebar.
  await expect(page.getByRole("link", { name: "Connections" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Account: / }).click();
  await expect(
    page.getByRole("menuitem", { name: "Connections" }),
  ).toHaveAttribute("href", "/connections");
  await page.keyboard.press("Escape");

  // An app that needs no sign-in has nothing to connect.
  await find(page, "hacker news", "hackernews");
  await expect(card(page, "hackernews")).toContainText("No setup needed");
  await expect(
    card(page, "hackernews").getByRole("button", { name: /^Connect/ }),
  ).toHaveCount(0);
});

test.describe("in Bengali", () => {
  test.use({ locale: "bn-BD" });

  test("the catalogue speaks Bengali, with Bengali digits", async ({
    page,
    baseURL,
  }) => {
    // Errors only (a missing message is one): the dev server warns about
    // its own CSS preloads when a test lingers on a page.
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") {
        problems.push(message.text());
      }
    });
    page.on("pageerror", (error) => problems.push(error.message));
    const session = await signedIn(page, baseURL, "connections-bengali");
    // As if chosen in this browser: the cookie (sign-in set English) and
    // the account, which a signed-in page would otherwise switch back to.
    await db.query(`update "user" set locale = 'bn' where id = $1`, [
      session.userId,
    ]);
    await page
      .context()
      .addCookies([{ name: "app_locale", value: "bn", url: session.baseURL }]);
    await page.goto("/connections", HYDRATED);
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await expect(page).toHaveTitle(/^সংযোগ/);
    await expect(
      page.getByRole("heading", { name: "সংযোগ", level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "সব অ্যাপ" })).toBeVisible();
    await expect(count(page)).toHaveText(/^[০-৯,]+টি অ্যাপের মধ্যে ১–২৪$/);
    const gmail = card(page, "gmail");
    await expect(
      gmail.getByRole("button", { name: "Gmail সংযোগ করুন" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "পরের পৃষ্ঠা" })).toBeVisible();

    await page.getByRole("searchbox", { name: "অ্যাপ খুঁজুন" }).fill("zzqx-nothing");
    await expect(
      page.getByText("“zzqx-nothing”-এর সঙ্গে মেলে এমন কোনো অ্যাপ নেই"),
    ).toBeVisible();
    await page.getByRole("link", { name: "খোঁজা মুছুন" }).click();
    await expect(page).toHaveURL(/\/connections$/);

    await page.getByRole("link", { name: "সংযুক্ত", exact: true }).click();
    await expect(page.getByText("এখনো কিছু সংযুক্ত নেই")).toBeVisible();
    await expect(count(page)).toHaveText("কোনো সংযুক্ত অ্যাপ নেই");
    expect(problems).toEqual([]);
  });
});

test("search narrows the list and lives in the URL", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "connections-search");
  await page.goto("/connections", HYDRATED);
  await expect(card(page, "gmail")).toBeVisible();
  await find(page, "google docs", "googledocs");
  await expect(card(page, "gmail")).toHaveCount(0);
  await expect(count(page)).toHaveText(/^\d+ apps?$/);

  // Shareable: a fresh load of the URL shows the same list.
  await page.reload();
  await expect(
    page.getByRole("searchbox", { name: "Search apps" }),
  ).toHaveValue("google docs");
  await expect(card(page, "googledocs")).toBeVisible();

  await page
    .getByRole("searchbox", { name: "Search apps" })
    .fill("zzqx-nothing");
  await expect(page.getByText("No apps match “zzqx-nothing”")).toBeVisible();
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(card(page, "gmail")).toBeVisible();
});

test("pages are links, and Back returns to the first", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "connections-pages");
  await page.goto("/connections", HYDRATED);
  await expect(count(page)).toHaveText(/^1–24 of/);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/[?&]page=2/);
  await expect(count(page)).toHaveText(/^25–/);
  await page.goBack();
  await expect(page).toHaveURL(/\/connections$/);
  await expect(count(page)).toHaveText(/^1–24 of/);
  // A page past the end shows the last one instead of failing.
  await page.goto("/connections?page=999&filter=bogus");
  await expect(count(page)).not.toHaveText(/^1–24 of/);
});

test("connect, deny and disconnect", async ({ page, baseURL }) => {
  await signedIn(page, baseURL, "connections-connect");
  await page.goto("/connections", HYDRATED);

  await find(page, "google docs", "googledocs");
  await connect(page, "googledocs", "Google Docs", "Allow");
  // Back on the catalogue, at the same search.
  await expect(page).toHaveURL(/\/connections\?q=google\+docs$/);
  await expect(card(page, "googledocs")).toHaveAttribute(
    "data-status",
    "connected",
  );
  await expect(card(page, "googledocs")).toContainText("Connected");

  await find(page, "gmail", "gmail");
  await connect(page, "gmail", "Gmail", "Deny");
  await expect(page.getByTestId("connection-callback-title")).toHaveText(
    "Gmail wasn't connected",
  );
  await page.getByRole("link", { name: "Back to connections" }).click();
  await expect(card(page, "gmail")).toHaveAttribute(
    "data-status",
    "not-connected",
  );

  await page.goto("/connections?filter=connected");
  await expect(count(page)).toHaveText("1 connected app");
  await page.getByRole("button", { name: "Options for Google Docs" }).click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(
    "The assistant will no longer be able to read or change anything there until you connect it again.",
  );
  await dialog.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Disconnected Google Docs")).toBeVisible();
  await expect(page.getByText("Nothing connected yet")).toBeVisible();
});

test("a connection is its owner's alone; a forged callback shows failure", async ({
  browser,
  baseURL,
}) => {
  const ownerPage = await (await browser.newContext()).newPage();
  await signedIn(ownerPage, baseURL, "connections-owner");
  await ownerPage.goto("/connections?q=notion", HYDRATED);
  await expect(card(ownerPage, "notion")).toBeVisible();
  const accountId = await connect(ownerPage, "notion", "Notion", "Allow");
  expect(accountId).not.toBe("");
  await expect(card(ownerPage, "notion")).toHaveAttribute(
    "data-status",
    "connected",
  );

  const otherPage = await (await browser.newContext()).newPage();
  const other: Session = await signedIn(
    otherPage,
    baseURL,
    "connections-other",
  );
  await otherPage.goto("/connections?filter=connected");
  await expect(otherPage.getByText("Nothing connected yet")).toBeVisible();
  await otherPage.goto("/connections?q=notion");
  await expect(card(otherPage, "notion")).toHaveAttribute(
    "data-status",
    "not-connected",
  );

  for (const id of [accountId, "ca_made_up_000001"]) {
    await otherPage.goto(
      `/connections/callback?toolkit=notion&status=success&connected_account_id=${id}`,
    );
    await expect(otherPage.getByTestId("connection-callback-title")).toHaveText(
      "Notion wasn't connected",
    );
  }

  const status = await fetch(
    `${baseURL}/api/connections/status?toolkits=notion`,
    { headers: { cookie: other.cookie } },
  );
  expect(status.status).toBe(200);
  expect(await status.json()).toMatchObject({
    toolkits: [{ slug: "notion", status: "not-connected" }],
  });
});

test("the connect route refuses anonymous and cross-origin requests", async ({
  baseURL,
}) => {
  const url = `${baseURL}/api/connections/link`;
  const body = new URLSearchParams({ toolkit: "gmail" });
  const anonymous = await fetch(url, {
    method: "POST",
    body,
    headers: { origin: baseURL ?? "" },
    redirect: "manual",
  });
  expect(anonymous.status).toBe(401);

  const session = await signIn(db, baseURL ?? "", "connections-csrf");
  const crossOrigin = await fetch(url, {
    method: "POST",
    body,
    headers: { origin: "https://evil.example", cookie: session.cookie },
    redirect: "manual",
  });
  expect(crossOrigin.status).toBe(403);

  const json = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ toolkit: "gmail" }),
    headers: {
      origin: baseURL ?? "",
      cookie: session.cookie,
      "content-type": "application/json",
      accept: "application/json",
    },
  });
  expect(json.status).toBe(200);
  expect(await json.json()).toEqual({
    url: expect.stringMatching(/^\/connections\/mock-authorize\?token=/),
  });

  const notConnectable = await fetch(url, {
    method: "POST",
    body: JSON.stringify({ toolkit: "hackernews" }),
    headers: {
      origin: baseURL ?? "",
      cookie: session.cookie,
      "content-type": "application/json",
      accept: "application/json",
    },
  });
  expect(notConnectable.status).toBe(409);
});

test("the permissions setting is saved for later", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "connections-permissions");
  await page.goto("/settings/permissions");
  const ask = page.getByRole("radio", { name: "Ask first", exact: true });
  const bypass = page.getByRole("radio", { name: "Bypass", exact: true });
  await expect(ask).toBeChecked();
  await bypass.click();
  await expect(bypass).toBeChecked();
  await expect(page.getByText("Saving")).toHaveCount(0);
  await page.reload();
  await expect(bypass).toBeChecked();
  await ask.click();
  await expect(page.getByText("Saving")).toHaveCount(0);
  await page.reload();
  await expect(ask).toBeChecked();
});
