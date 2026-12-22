import { type ConsoleMessage, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  signIn,
  signInAdmin,
  totp,
} from "./chat-helpers.mts";

/*
 * The admin passkey check, in a browser with Chromium's virtual
 * authenticator (a platform passkey that verifies its user): an admin
 * without a passkey adds one there (password and two-factor code first;
 * settings refuses it), an admin with one unlocks the area for 15 minutes,
 * and when that runs out the area asks again, on a navigation (keeping the
 * query) and on an action.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/** A passkey authenticator in this page's browser, like Touch ID. */
async function addAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

/** Ends the admin's 15 minutes, as if they had passed. */
async function expire(admin: AdminSession) {
  await db.query(
    "update admin_verification set verified_at = now() - interval '16 minutes' where user_id = $1",
    [admin.userId],
  );
}

function collectProblems(page: Page) {
  const problems: string[] = [];
  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

test("an admin adds a passkey, unlocks admin, and is asked again after 15 minutes", async ({
  page,
  baseURL,
}) => {
  const admin = await signInAdmin(db, baseURL ?? "", "passkey", {
    unlocked: false,
  });
  const target = await signIn(db, baseURL ?? "", "passkey-target");
  const { rows } = await db.query<{ id: string }>(
    'select id from "user" where email = $1',
    [target.email],
  );
  const targetId = rows[0]?.id ?? "";
  await addCookies(page.context(), admin);
  await addAuthenticator(page);
  const nav = page.getByRole("link", { name: "Users", exact: true });

  // Settings won't add an admin's passkey: a password is not enough.
  await page.goto("/settings/security", ADMIN_READY);
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(
    page.getByText("Unlock admin first, then try again."),
  ).toBeVisible();
  // From here on, no console errors or warnings (that refusal is a 403 the
  // browser logs).
  const problems = collectProblems(page);

  // No passkey yet: only the way to add one, after the password and code.
  await page.goto("/admin", ADMIN_READY);
  await expect(page.getByTestId("admin-needs-passkey")).toBeVisible();
  await expect(nav).toHaveCount(0);
  await page.getByRole("button", { name: "Add passkey" }).click();
  const enrol = page.getByRole("dialog", { name: "Add passkey" });
  await enrol.getByLabel("Password", { exact: true }).fill(admin.password);
  await enrol.getByLabel("Authentication code").fill(totp(admin.totpSecret));
  await enrol.getByRole("button", { name: "Continue" }).click();

  // A passkey, no check yet on this session: the check, nothing else.
  await expect(page).toHaveURL(/\/admin\/verify\?next=%2Fadmin$/);
  await expect(page.getByTestId("admin-unlock")).toBeVisible();
  await page.goto("/admin/users", ADMIN_READY);
  await expect(page.getByTestId("admin-unlock")).toBeVisible();
  await expect(nav).toHaveCount(0);
  expect((await page.request.get("/api/admin/users")).status()).toBe(403);
  await page.getByRole("button", { name: "Use passkey" }).click();
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  await expect(nav).toBeVisible();
  expect((await page.request.get("/api/admin/users")).status()).toBe(200);
  const events = await db.query<{ type: string }>(
    "select type from auth_event where user_id = $1 and type like 'admin_%'",
    [admin.userId],
  );
  expect(events.rows.map((row) => row.type)).toEqual(["admin_verified"]);

  // Fifteen minutes on, a page asks again, then comes back to the same
  // query.
  await expire(admin);
  await page.goto("/admin/users?q=passkey", ADMIN_READY);
  await expect(page).toHaveURL(
    /\/admin\/verify\?next=%2Fadmin%2Fusers%3Fq%3Dpasskey$/,
  );
  await page.getByRole("button", { name: "Use passkey" }).click();
  await expect(page).toHaveURL(/\/admin\/users\?q=passkey$/);
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

  // Fifteen minutes on, a navigation inside the area asks again, then
  // carries on to where the admin was going.
  await expire(admin);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/verify\?next=%2Fadmin$/);
  await expect(page.getByTestId("admin-unlock")).toBeVisible();
  // The area's shell went with it, even on a client-side navigation.
  await expect(nav).toHaveCount(0);
  await page.getByRole("button", { name: "Use passkey" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  // And an action on a page left open asks for the passkey, then the
  // password, then goes through.
  await page.goto(`/admin/users/${targetId}`, ADMIN_READY);
  await expire(admin);
  await page.getByRole("button", { name: "Ban", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Ban / });
  await dialog.getByLabel("Reason").fill("e2e");
  await dialog.getByRole("button", { name: "Ban account" }).click();
  await page
    .getByRole("dialog", { name: "Unlock admin" })
    .getByRole("button", { name: "Use passkey" })
    .click();
  await passSudo(page, admin.password, page.getByText(/^Banned /).first());
  await db.query("delete from user_ban where user_id = $1", [targetId]);
  expect(problems).toEqual([]);
});

test("the check is the ordinary 404 for anyone but an admin", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "passkey-normal");
  await addCookies(page.context(), session);
  const response = await page.goto("/admin/verify");
  expect(response?.status()).toBe(404);
  await expect(page.getByTestId("admin-unlock")).toHaveCount(0);
});
