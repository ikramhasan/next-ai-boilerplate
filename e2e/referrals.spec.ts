import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, signIn, turnstileFrameNotLoaded } from "./chat-helpers.mts";

/*
 * Invite links end to end: the link names the inviter, the sign-up form
 * remembers them, and the new account is recorded as theirs; a typed code
 * does the same, and a dead link still leads to signing up.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(90_000);

const CODE = `E2E${Array.from({ length: 5 }, () => "23456789ABCDEFGH"[Math.floor(Math.random() * 16)]).join("")}`;
const PASSWORD = `e2e ${crypto.randomUUID()} pass`;

let db: Client;
let inviter: Awaited<ReturnType<typeof signIn>>;

async function setReferrals(on: boolean) {
  await db.query(
    `insert into app_setting (id, referrals_enabled) values (true, $1)
     on conflict (id) do update set referrals_enabled = $1`,
    [on],
  );
}

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  inviter = await signIn(db, baseURL ?? "", "inviter");
  await db.query(
    `insert into referral_code (user_id, code) select id, $2 from "user" where email = $1`,
    [inviter.email, CODE],
  );
  await setReferrals(true);
});

test.afterAll(async () => {
  await setReferrals(false);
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
