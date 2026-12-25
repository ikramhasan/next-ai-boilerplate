import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  confirmationLink,
  database,
  resetSignInLimits,
  signIn,
  signInAdmin,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * Gift codes end to end: an admin makes one and sees it once, a user enters
 * it, a stranger opens its link, signs up and ends up with the credits, and
 * the admin ends it.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const NAME = `Launch ${crypto.randomUUID().slice(0, 8)}`;
const PASSWORD = `e2e ${crypto.randomUUID()} pass`;

let db: Client;
let code = "";
let link = "";
let admin: Awaited<ReturnType<typeof signInAdmin>>;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(120_000);
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "gift-admin");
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

async function giftMicros(email: string): Promise<number[]> {
  const { rows } = await db.query<{ amount: string }>(
    `select amount_micros as amount from credit_grant g
     join "user" u on u.id = g.user_id where u.email = $1 and kind = 'gift'`,
    [email],
  );
  return rows.map((row) => Number(row.amount));
}

test("an admin makes a code and sees it once", async ({ browser }) => {
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto("/admin/gifts", ADMIN_READY);
  await page.getByRole("button", { name: "New gift code" }).click();
  await page.getByLabel("Name", { exact: true }).fill(NAME);
  await page.getByLabel("Credits each").fill("250");
  await page.getByLabel("How many people").fill("2");
  await expect(page.getByTestId("admin-gift-cost")).toContainText(
    "Up to 500 credits in all",
  );
  await page.getByRole("button", { name: "Create" }).click();
  const field = page.getByLabel("Code", { exact: true });
  await passSudo(page, admin.password, field);
  code = await field.inputValue();
  expect(code).toMatch(/^(?:[2-9A-Z]{4}-){3}[2-9A-Z]{4}$/);
  link = `/redeem/${code}`;
  await expect(page.getByLabel("Link", { exact: true })).toHaveValue(
    new RegExp(`${link}$`),
  );
  // Closing by accident would lose it.
  await page.keyboard.press("Escape");
  await expect(field).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(field).toBeHidden();

  const row = page.getByTestId("admin-gift-row").filter({ hasText: NAME });
  await expect(row).toContainText("0 of 2 used");
  await page.reload(ADMIN_READY);
  await expect(row).toBeVisible();
  expect(await page.content()).not.toContain(code);
  expect(problems).toEqual([]);
  await context.close();
});

test("a user enters it once", async ({ browser, baseURL }) => {
  const user = await signIn(db, baseURL ?? "", "gift-user");
  const context = await browser.newContext();
  await addCookies(context, user);
  const page = await context.newPage();
  const problems = watchConsole(page);
  await page.goto("/settings/usage", ADMIN_READY);
  const open = page.getByRole("button", { name: "Have a gift code?" });
  const field = page.getByLabel("Gift code");
  const redeem = page.getByRole("button", { name: "Redeem" });
  await open.click();
  await field.fill("2222-2222-2222-2222");
  await redeem.click();
  await expect(page.getByText(/^This code can’t be used\./)).toBeVisible();
  await field.fill(` ${code.toLowerCase()} `);
  await redeem.click();
  await expect(page.getByText("250 credits added")).toBeVisible();
  expect(await giftMicros(user.email)).toEqual([250_000_000]);
  // The sidebar's meter follows, without a reload: 500 at sign-up, and these.
  await expect(
    page.locator('[data-slot="credit-meter"]').first(),
  ).toContainText("750");

  await page.goto(link, ADMIN_READY);
  await expect(
    page.getByRole("heading", { name: "You’ve already used this gift" }),
  ).toBeVisible();
  expect(problems).toEqual([]);
  await context.close();
});

test("a stranger's link survives signing up", async ({ page, browser }) => {
  const problems = watchConsole(page);
  await page.goto(link);
  await expect(
    page.getByRole("heading", { name: "250 credits for you" }),
  ).toBeVisible();
  // Wandering off and coming back without the link's address.
  await page.goto("/sign-up");
  await expect(page).toHaveURL(`/sign-up?next=${encodeURIComponent(link)}`);
  await expect(
    page.getByText("Create an account to get your credits."),
  ).toBeVisible();
  const email = `e2e-gift-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await resetSignInLimits(db);
  await page.getByLabel("Name", { exact: true }).fill("Gift Person");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await expect(page.locator('[name="cf-turnstile-response"]')).not.toHaveValue(
    "",
    { timeout: 30_000 },
  );
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email/);
  expect(problems).toEqual([]);

  // The email is opened in another browser, which never saw the link.
  const other = await browser.newContext();
  const theirs = await other.newPage();
  await theirs.goto(await confirmationLink(email));
  await theirs.getByRole("link", { name: "Sign in" }).click();
  await expect(theirs.getByText("Sign in to get your credits.")).toBeVisible();
  await theirs.getByLabel("Email").fill(email);
  await theirs.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await expect(
    theirs.locator('[name="cf-turnstile-response"]'),
  ).not.toHaveValue("", { timeout: 30_000 });
  await theirs.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(theirs).toHaveURL(link);
  // Arriving gives nothing; the button does.
  await expect(
    theirs.getByRole("button", { name: "Add to my account" }),
  ).toBeVisible();
  expect(await giftMicros(email)).toEqual([]);
  await theirs.getByRole("button", { name: "Add to my account" }).click();
  await expect(
    theirs.getByRole("heading", { name: "250 credits added" }),
  ).toBeVisible();
  expect(await giftMicros(email)).toEqual([250_000_000]);
  await other.close();

  // That was the last of it: the next visitor learns no more than that.
  await page.goto(link);
  await expect(
    page.getByRole("heading", { name: "This code can’t be used" }),
  ).toBeVisible();
  // Nor is anyone promised its credits on the way to an account.
  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  await expect(page).toHaveURL("/sign-up");
  await expect(
    page.getByText("Create an account to get your credits."),
  ).toHaveCount(0);
});

test("an admin finds a code, and ends a gift", async ({ browser }) => {
  const context = await browser.newContext();
  await addCookies(context, admin);
  const page = await context.newPage();
  await page.goto("/admin/gifts", ADMIN_READY);
  await page.getByRole("button", { name: "New gift code" }).click();
  const batch = `Partner ${NAME}`;
  await page.getByLabel("Name", { exact: true }).fill(batch);
  await page.getByRole("button", { name: "Single-use codes" }).click();
  await page.getByLabel("Credits each").fill("10");
  await page.getByLabel("How many codes").fill("3");
  await page.getByRole("button", { name: "Create" }).click();
  const codes = page.getByLabel("Codes", { exact: true });
  await expect(codes).toBeVisible();
  const [first = "", second = ""] = (await codes.inputValue()).split("\n");
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByLabel("Search by name or code").fill(first);
  await expect(page.getByTestId("admin-gift-match")).toContainText(
    "hasn’t been used up",
  );
  const row = page.getByTestId("admin-gift-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(batch);
  await row.getByRole("button", { name: `More for ${batch}` }).click();
  await page.getByRole("menuitem", { name: "End" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "End", exact: true })
    .click();
  await expect(row).toContainText("Ended");

  await page.goto("/admin/audit", ADMIN_READY);
  await expect(
    page.getByText(new RegExp(`ended the gift code ${batch}$`)).first(),
  ).toBeVisible();
  await page.goto(`/redeem/${second}`, ADMIN_READY);
  await expect(
    page.getByRole("heading", { name: "This code can’t be used" }),
  ).toBeVisible();
  await context.close();
});
