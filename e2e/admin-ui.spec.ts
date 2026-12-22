import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  menuSettled,
  signIn,
  signInAdmin,
  signUp,
} from "./chat-helpers.mts";

/*
 * The admin UI in a browser, against the production build: the admin
 * links only admins get, the users list driven by the URL (search, sort,
 * filters, pages, back and forward), and the account actions with the
 * password prompt, their effect and their audit entries. The app
 * switches are in admin-switches.spec.ts.
 */

test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "ui-admin");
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

async function openAccountMenu(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^Account: / }).click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await menuSettled(page);
}

async function userId(email: string) {
  const { rows } = await db.query<{ id: string }>(
    'select id from "user" where email = $1',
    [email],
  );
  return rows[0]?.id ?? "";
}

test("only an admin's account menu links to the admin area", async ({
  browser,
  baseURL,
}) => {
  const user = await signIn(db, baseURL ?? "", "ui-plain");
  const userContext = await browser.newContext();
  await addCookies(userContext, user);
  const page = await userContext.newPage();
  const problems = watchConsole(page);
  await openAccountMenu(page);
  await expect(page.getByRole("menuitem", { name: "Admin" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Usage" })).toHaveCount(0);
  // Nothing of it in the page either: no link, no label in the payload.
  const html = await page.content();
  expect(html).not.toMatch(/href="\/admin/);
  expect(html).not.toContain("/admin/usage");
  expect(problems).toEqual([]);
  await userContext.close();

  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  await openAccountMenu(adminPage);
  // Usage is reached from the admin area's navigation, not this menu.
  await expect(adminPage.getByRole("menuitem", { name: "Usage" })).toHaveCount(
    0,
  );
  await adminPage.getByRole("menuitem", { name: "Admin" }).click();
  await expect(adminPage).toHaveURL(/\/admin$/);
  await expect(
    adminPage.getByRole("heading", { level: 1, name: "Overview" }),
  ).toBeVisible();
  await adminContext.close();
});

test("the users list filters, sorts and pages through the URL", async ({
  browser,
  baseURL,
}) => {
  const tag = `uitbl${crypto.randomUUID().slice(0, 6)}`;
  const emails: string[] = [];
  for (let index = 0; index < 3; index++) {
    emails.push((await signUp(db, baseURL ?? "", tag)).email);
  }
  // One of them is banned (straight in the database: this test is the list).
  const bannedId = await userId(emails[1] ?? "");
  await db.query(
    "insert into user_ban (user_id, reason) values ($1, 'e2e list')",
    [bannedId],
  );

  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto("/admin/users", ADMIN_READY);
  const count = page.getByTestId("admin-users-count");
  const rows = page.getByRole("table", { name: "Users" }).locator("tbody tr");

  // Search (debounced) writes ?q= and narrows the list.
  await page
    .getByRole("searchbox", { name: "Search by name or email" })
    .fill(tag);
  await expect(page).toHaveURL(new RegExp(`[?&]q=${tag}`));
  await expect(count).toContainText("3 users match");
  await expect(rows).toHaveCount(3);

  // Sorting by name: ?sort=name&dir=asc, the header says so.
  await page.getByRole("button", { name: "User", exact: true }).click();
  await expect(page).toHaveURL(/sort=name&dir=asc/);
  await expect(
    page.getByRole("columnheader", { name: /User/ }),
  ).toHaveAttribute("aria-sort", "ascending");

  // A filter from the sheet, shown as a chip, removable.
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filter users" });
  await sheet.getByRole("button", { name: "Banned", exact: true }).click();
  await expect(page).toHaveURL(/status=banned/);
  await expect(sheet).toContainText("1 user");
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(count).toContainText("1 user match");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(emails[1] ?? "");
  await page.getByRole("button", { name: "Remove filter: Banned" }).click();
  await expect(page).not.toHaveURL(/status=/);
  await expect(rows).toHaveCount(3);

  // Pages: one row per page, next, then back with the browser.
  await page.goto(`/admin/users?q=${tag}&pageSize=1`, ADMIN_READY);
  await expect(page.getByText("1–1 of 3 users")).toBeVisible();
  await page.getByRole("button", { name: "Go to next page" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText("2–2 of 3 users")).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/page=2/);
  await expect(page.getByText("1–1 of 3 users")).toBeVisible();
  // A shared link opens the same view.
  const shared = await context.newPage();
  await shared.goto(`/admin/users?q=${tag}&status=banned`);
  await expect(shared.getByTestId("admin-users-count")).toContainText(
    "1 user match",
  );
  await expect(
    shared.getByRole("button", { name: "Remove filter: Banned" }),
  ).toBeVisible();

  // Nothing matches: the empty state clears everything.
  await page.goto(`/admin/users?q=${tag}-nobody`, ADMIN_READY);
  await expect(page.getByTestId("admin-users-no-match")).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test("an admin bans, lifts, caps and signs out an account, all audited", async ({
  browser,
  baseURL,
}) => {
  const target = await signIn(db, baseURL ?? "", "ui-target");
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto(`/admin/users/${target.userId}`, ADMIN_READY);
  await expect(page.getByTestId("admin-user-profile")).toContainText(
    target.email,
  );

  // Ban for 7 days, with the password asked for on the way.
  await page.getByRole("button", { name: "Ban", exact: true }).click();
  const ban = page.getByRole("dialog", { name: /^Ban / });
  await expect(ban).toContainText("Signed out of 1 session at once.");
  await ban.getByRole("button", { name: "Ban account" }).click();
  await expect(ban.getByText("Give a reason")).toBeVisible();
  await ban.getByLabel("Reason").fill("e2e: automated traffic");
  await ban.getByRole("button", { name: "7 days" }).click();
  await ban.getByRole("button", { name: "Ban account" }).click();
  await passSudo(page, admin.password, page.getByText("Banned Chat Tester"));
  await expect(page.getByText("1 session ended.")).toBeVisible();
  await expect(page.getByTestId("admin-user-ban")).toContainText(
    "e2e: automated traffic",
  );
  // The ban is real: the target's session is gone.
  const session = await fetch(`${baseURL}/api/auth/get-session`, {
    headers: { cookie: target.cookie },
  });
  expect(await session.json()).toBeNull();

  // Lift it (no second password prompt within 10 minutes).
  await page.getByRole("button", { name: "Lift ban" }).click();
  await page
    .getByRole("dialog", { name: /^Lift the ban/ })
    .getByRole("button", { name: "Lift ban" })
    .click();
  await expect(page.getByText("Lifted the ban on Chat Tester")).toBeVisible();
  await expect(page.getByTestId("admin-user-ban")).toHaveCount(0);

  // Sign out everywhere.
  await page.getByRole("button", { name: "Sign out everywhere" }).click();
  await page
    .getByRole("dialog", { name: /^Sign .* out everywhere/ })
    .getByRole("button", { name: "Sign out everywhere" })
    .click();
  await expect(page.getByText("Signed Chat Tester out")).toBeVisible();

  // The audit log has all three, readable, about this account.
  await page.goto(`/admin/audit?target=${target.userId}`, ADMIN_READY);
  const log = page.getByRole("table", { name: "Audit log" });
  await expect(log.locator("tbody tr")).toHaveCount(3);
  await expect(log).toContainText("Reason: e2e: automated traffic");
  await expect(log).toContainText("lifted the ban on");
  await expect(log).toContainText("signed");
  await expect(page.getByText(`About ${target.email}`)).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test("actions an admin cannot take are disabled, with the reason", async ({
  browser,
}) => {
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  await page.goto(`/admin/users/${admin.userId}`, ADMIN_READY);
  await expect(
    page.getByRole("button", { name: "Ban", exact: true }),
  ).toBeDisabled();
  await expect(page.getByTestId("admin-actions-disabled")).toContainText(
    "your own account",
  );
  await context.close();
});

test("an admin blocks an email domain, then removes the rule", async ({
  browser,
}) => {
  const domain = `e2e-${crypto.randomUUID().slice(0, 8)}.example.org`;
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto("/admin/settings", ADMIN_READY);
  await page.getByRole("button", { name: "Add domain" }).click();
  const dialog = page.getByRole("dialog", { name: "Add domain" });
  await dialog.getByLabel("Domain").fill(domain);
  await expect(dialog.getByText(/No one can sign up/)).toBeVisible();
  await dialog
    .getByRole("button", { name: "Block", exact: true })
    .last()
    .click();
  await passSudo(
    page,
    admin.password,
    page.getByText(`${domain} is blocked`, { exact: true }),
  );
  const remove = page.getByRole("button", { name: `Remove ${domain}` });
  await expect(remove).toBeVisible();
  await remove.click();
  await page
    .getByRole("dialog", { name: `Remove ${domain}?` })
    .getByRole("button", { name: "Remove", exact: true })
    .click();
  await passSudo(
    page,
    admin.password,
    page.getByText(`${domain} removed`, { exact: true }),
  );
  await expect(remove).toHaveCount(0);
  await page.goto("/admin/audit", ADMIN_READY);
  await expect(
    page.getByText(`blocked sign-ups from ${domain}`).first(),
  ).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});
