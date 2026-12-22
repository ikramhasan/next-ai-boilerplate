import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  database,
  signIn,
  signInAdmin,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * Invite links end to end: the link names the inviter, the sign-up form
 * remembers them, and the new account is recorded as theirs; a typed code
 * does the same, and a dead link still leads to signing up. Then the
 * reward: the invited person subscribes, both pages show it, and an admin
 * pays the inviter.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const CODE = `E2E${Array.from({ length: 5 }, () => "23456789ABCDEFGH"[Math.floor(Math.random() * 16)]).join("")}`;
const PASSWORD = `e2e ${crypto.randomUUID()} pass`;

let db: Client;
let inviter: Awaited<ReturnType<typeof signIn>>;

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  inviter = await signIn(db, baseURL ?? "", "inviter");
  await db.query(
    `insert into referral_code (user_id, code) select id, $2 from "user" where email = $1`,
    [inviter.email, CODE],
  );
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

async function fillAndSubmit(page: Page, email: string) {
  await page.getByLabel("Name").fill("Invited Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await expect(page.locator('[name="cf-turnstile-response"]')).not.toHaveValue(
    "",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Create account" }).click();
}

async function inviterEmailOf(email: string) {
  const { rows } = await db.query<{ email: string }>(
    `select r.email from referral
     join "user" i on i.id = invitee_id join "user" r on r.id = referrer_id
     where i.email = $1`,
    [email],
  );
  return rows[0]?.email;
}

test("an invite link leads to an account recorded as the inviter's", async ({
  page,
}) => {
  const problems = watchConsole(page);
  await page.goto(`/i/${CODE.toLowerCase()}`);
  await expect(page).toHaveTitle(/You’re invited to/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /invited you$/,
  );
  await expect(page.getByText(/500 extra credits/)).toBeVisible();
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page).toHaveURL("/sign-up");
  await expect(page.getByText(/invited you\.$/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Have an invite code?" }),
  ).toHaveCount(0);
  const email = `e2e-invited-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await fillAndSubmit(page, email);
  await expect(page).toHaveURL(/\/check-email$/);
  expect(await inviterEmailOf(email)).toBe(inviter.email);
  expect(problems).toEqual([]);
});

test("a typed code is checked first, then counts", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByRole("button", { name: "Have an invite code?" }).click();
  await page.getByLabel("Invite code").fill("2222-2222");
  const email = `e2e-typed-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await fillAndSubmit(page, email);
  await expect(page.getByText("That invite code isn’t valid.")).toBeVisible();
  await page.getByLabel("Invite code").fill(` ${CODE.toLowerCase()} `);
  await fillAndSubmit(page, email);
  await expect(page).toHaveURL(/\/check-email$/);
  expect(await inviterEmailOf(email)).toBe(inviter.email);
});

test("a dead link leads on, and a signed-in visitor into the app", async ({
  browser,
}) => {
  const visitor = await browser.newPage();
  await visitor.goto("/i/22222222");
  await expect(visitor).toHaveURL(/\/sign-up$/);
  await visitor.close();
  const context = await browser.newContext();
  await addCookies(context, inviter);
  const page = await context.newPage();
  await page.goto(`/i/${CODE}`);
  await expect(page.getByRole("link", { name: "Open the app" })).toBeVisible();
  await context.close();
});

test("an invited person subscribes, and both sides get their credits", async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(150_000);
  const friend = await signIn(db, baseURL ?? "", "invited-friend");
  await db.query(`update "user" set name = 'Omar Ali' where email = $1`, [
    friend.email,
  ]);

  // The friend enters the code after signing up, then subscribes.
  const friendContext = await browser.newContext();
  await addCookies(friendContext, friend);
  const theirs = await friendContext.newPage();
  const problems = watchConsole(theirs);
  await theirs.goto("/referrals", ADMIN_READY);
  await theirs.getByRole("button", { name: "Have an invite code?" }).click();
  await theirs.getByLabel("Invite code").fill(CODE);
  await theirs.getByRole("button", { name: "Apply" }).click();
  await expect(
    theirs.getByText("Subscribe to get 500 extra credits"),
  ).toBeVisible();
  await expect(
    theirs.getByRole("button", { name: "Have an invite code?" }),
  ).toHaveCount(0);
  await theirs.goto("/settings/billing", ADMIN_READY);
  await expect(
    theirs.getByText("Subscribe and get 500 extra credits."),
  ).toBeVisible();
  await theirs
    .locator('[data-slot="plan"][data-plan="plus"]')
    .getByRole("button")
    .click();
  await theirs.getByRole("button", { name: /^Pay / }).click();
  await expect(theirs).toHaveURL(/\/settings\/billing$/);
  await expect(theirs.locator('[data-slot="billing-plan"]')).toBeVisible();
  const { rows: grants } = await db.query<{ amount: string }>(
    `select amount_micros as amount from credit_grant g
     join "user" u on u.id = g.user_id
     where u.email = $1 and kind = 'referral'`,
    [friend.email],
  );
  expect(grants.map((row) => Number(row.amount))).toEqual([500_000_000]);
  expect(problems).toEqual([]);
  await friendContext.close();

  // The inviter sees them, and when the credits come.
  const context = await browser.newContext();
  await addCookies(context, inviter);
  const page = await context.newPage();
  await page.goto("/");
  await page.getByRole("button", { name: /^Account: / }).click();
  await page.getByRole("menuitem", { name: "Invite friends" }).click();
  await expect(page).toHaveURL(/\/referrals$/);
  await expect(page.getByLabel("Code", { exact: true })).toHaveValue(CODE);
  const row = page.getByRole("listitem").filter({ hasText: "Omar" });
  await expect(row).toContainText(/500 on /);
  await expect(row).not.toContainText(friend.email);

  // An admin pays it now.
  const admin = await signInAdmin(db, baseURL ?? "", "referral-admin");
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();
  const adminProblems = watchConsole(adminPage);
  await adminPage.goto("/admin/referrals?status=held", ADMIN_READY);
  await adminPage
    .getByRole("listitem")
    .filter({ hasText: friend.email })
    .getByRole("button", { name: "Approve" })
    .click();
  await adminPage
    .getByRole("dialog")
    .getByRole("button", { name: "Approve" })
    .click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText("Credits paid", { exact: true }),
  );
  expect(adminProblems).toEqual([]);
  await adminContext.close();
  await page.reload();
  await expect(row).toContainText("+500 credits");
  await context.close();
});

test("inviting by email shows one row, whoever it is", async ({ browser }) => {
  const context = await browser.newContext();
  await addCookies(context, inviter);
  const page = await context.newPage();
  await page.goto("/referrals", ADMIN_READY);
  const field = page.getByLabel("Invite by email");
  await field.fill("not-an-email");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  const email = `e2e-mailed-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await field.fill(email);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("listitem").filter({ hasText: email }),
  ).toContainText("Invited");
  await expect(field).toHaveValue("");
  await context.close();
});
