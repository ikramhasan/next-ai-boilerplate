import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  signInAdmin,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The waitlist, end to end: while sign-ups are closed a visitor joins, an
 * admin invites them, the email's link opens the sign-up form with the
 * address filled in, and only the invited address gets through. Closing
 * sign-ups changes the app for everyone, so this file runs in its own
 * `waitlist` project (after `app-switches`, which runs after every other
 * test), one test at a time, and opens sign-ups again at the end.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const MAILPIT = "http://127.0.0.1:54333/api/v1";
const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

let db: Client;
let admin: AdminSession;

async function setSignups(open: boolean) {
  await db.query(
    `insert into app_setting (id, signups_enabled) values (true, $1)
     on conflict (id) do update set signups_enabled = $1`,
    [open],
  );
}

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "waitlist");
  await setSignups(false);
});

test.afterAll(async () => {
  await setSignups(true);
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

async function waitForCaptcha(page: Page) {
  await expect(page.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
}

/** The newest email to `to` whose subject matches, as text. */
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

/** `/api/sign-up` as a script would call it (the captcha is a test key). */
async function apiSignUp(baseURL: string, email: string) {
  const form = new FormData();
  form.set("name", "Waitlist Person");
  form.set("email", email);
  form.set("password", `e2e ${crypto.randomUUID()} pass`);
  form.set("captcha", CAPTCHA);
  return fetch(`${baseURL}/api/sign-up`, {
    method: "POST",
    body: form,
    headers: { origin: baseURL },
  });
}

async function adminPage(page: Page, path: string) {
  await addCookies(page.context(), admin);
  await page.goto(path, ADMIN_READY);
}

test("join while closed, get invited, create the account", async ({
  page,
  browser,
  baseURL,
}) => {
  const origin = baseURL ?? "";
  await db.query("delete from rate_limit where key like 'app:waitlist:%'");
  const email = `e2e-waitlist-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const problems = watchConsole(page);

  // A visitor finds the waitlist instead of the sign-up form.
  await page.goto("/sign-up");
  await page.getByLabel("Email").fill(email.toUpperCase());
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Join waitlist" }).click();
  await expect(
    page.getByText(`We’ll email ${email.toUpperCase()}`),
  ).toBeVisible();
  const [entry] = (
    await db.query(
      "select email, invited_at from waitlist_entry where email = $1",
      [email],
    )
  ).rows;
  expect(entry).toMatchObject({ email, invited_at: null });

  // Joining again answers the same; another site cannot post it.
  const again = await fetch(`${origin}/api/waitlist`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email, captcha: CAPTCHA }),
  });
  expect(again.status).toBe(200);
  const crossSite = await fetch(`${origin}/api/waitlist`, {
    method: "POST",
    headers: {
      origin: "https://evil.example",
      "content-type": "application/json",
    },
    body: JSON.stringify({ email: "x@example.com", captcha: CAPTCHA }),
  });
  expect(crossSite.status).toBe(403);

  // Not invited yet: the address cannot sign up.
  expect((await apiSignUp(origin, email)).status).toBe(403);

  // The admin invites it from the list.
  const adminView = await browser.newPage();
  await adminPage(adminView, "/admin/waitlist");
  const row = adminView
    .getByTestId("admin-waitlist-row")
    .filter({ hasText: email });
  await row.getByRole("button", { name: `Invite ${email}` }).click();
  const confirm = adminView.getByRole("dialog", { name: `Invite ${email}?` });
  await confirm.getByRole("button", { name: "Invite", exact: true }).click();
  await passSudo(
    adminView,
    admin.password,
    adminView.getByText("Invitation sent", { exact: true }),
  );
  await expect(row).toHaveCount(0);
  const [event] = (
    await db.query(
      "select details from admin_event where action = 'waitlist.invite' and actor_user_id = $1 order by created_at desc limit 1",
      [admin.userId],
    )
  ).rows;
  expect(event.details).toMatchObject({ count: 1, emails: [email] });

  // The email's link fills in the address; the account is created.
  const text = await mailTo(email, /You're invited/);
  const link = text.match(/https?:\/\/\S+\/sign-up\?invite=[\w-]+/)?.[0];
  expect(link).toBeTruthy();
  await page.goto(new URL(link ?? "").pathname + new URL(link ?? "").search);
  const field = page.getByLabel("Email");
  await expect(field).toHaveValue(email);
  await expect(field).toHaveAttribute("readonly", "");
  await page.getByLabel("Name").fill("Waitlist Person");
  await page
    .getByLabel("Password", { exact: true })
    .fill(`e2e ${crypto.randomUUID()} pass`);
  await waitForCaptcha(page);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/check-email$/);
  const [account] = (
    await db.query('select id from "user" where email = $1', [email])
  ).rows;
  expect(account).toBeTruthy();

  // It shows as joined, linked to the account.
  await adminView.goto("/admin/waitlist?status=joined", ADMIN_READY);
  await expect(
    adminView.getByRole("link", { name: `Open the account of ${email}` }),
  ).toHaveAttribute("href", `/admin/users/${account.id}`);

  // A link with a made-up token shows the waitlist, not the form.
  await page.goto(
    "/sign-up?invite=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  );
  await expect(page.getByTestId("waitlist")).toBeVisible();
  expect(problems).toEqual([]);
  await adminView.close();
});

test("an address typed by the admin, then removed, cannot sign up", async ({
  page,
  baseURL,
}) => {
  const origin = baseURL ?? "";
  const email = `e2e-typed-${crypto.randomUUID().slice(0, 8)}@example.com`;
  await adminPage(page, "/admin/waitlist");
  await page.getByRole("button", { name: "Invite someone" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite someone" });
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Send invitation" }).click();
  await passSudo(
    page,
    admin.password,
    page.getByText("Invitation sent", { exact: true }),
  );
  await mailTo(email, /You're invited/);

  await page.goto("/admin/waitlist?status=invited", ADMIN_READY);
  const row = page.getByTestId("admin-waitlist-row").filter({ hasText: email });
  await row.getByRole("button", { name: `More for ${email}` }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  const confirm = page.getByRole("dialog", { name: `Remove ${email}?` });
  await expect(
    confirm.getByText("Their invitation stops working."),
  ).toBeVisible();
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await passSudo(
    page,
    admin.password,
    page.getByText(`Removed ${email}`, { exact: true }),
  );
  await expect(row).toHaveCount(0);

  expect((await apiSignUp(origin, email)).status).toBe(403);
  const { rowCount } = await db.query(
    "select 1 from admin_event where action = 'waitlist.remove' and details->>'email' = $1",
    [email],
  );
  expect(rowCount).toBe(1);
});
