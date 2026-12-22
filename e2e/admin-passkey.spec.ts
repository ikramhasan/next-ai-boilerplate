import { type ConsoleMessage, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  signIn,
  signInAdmin,
} from "./chat-helpers.mts";

/*
 * The admin passkey check, in a browser with Chromium's virtual
 * authenticator (a platform passkey that verifies its user): an admin
 * without a passkey is sent to add one, an admin with one unlocks the area
 * for 15 minutes, and when that runs out the area asks again, on a
 * navigation and on an action.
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
  const problems = collectProblems(page);
  const nav = page.getByRole("link", { name: "Users", exact: true });

  // No passkey yet: only the way to add one.
  await page.goto("/admin", ADMIN_READY);
  await expect(page.getByTestId("admin-needs-passkey")).toBeVisible();
  await expect(nav).toHaveCount(0);
  await page.getByRole("link", { name: "Add passkey" }).click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await page.getByRole("button", { name: "Add passkey" }).click();
  await expect(page.getByText("This device only")).toBeVisible();

  // A passkey, no check yet on this session: the check, nothing else.
  await page.goto("/admin/users", ADMIN_READY);
  await expect(page.getByTestId("admin-unlock")).toBeVisible();
  await expect(nav).toHaveCount(0);
  expect((await page.request.get("/api/admin/users")).status()).toBe(404);
  await page.getByRole("button", { name: "Use passkey" }).click();
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  await expect(nav).toBeVisible();
  expect((await page.request.get("/api/admin/users")).status()).toBe(200);
  const events = await db.query<{ type: string }>(
    "select type from auth_event where user_id = $1 and type like 'admin_%'",
    [admin.userId],
  );
  expect(events.rows.map((row) => row.type)).toEqual(["admin_verified"]);

  // Fifteen minutes on, a navigation inside the area asks again, then
  // carries on to where the admin was going.
  await expire(admin);
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/verify\?next=%2Fadmin$/);
  await expect(page.getByTestId("admin-unlock")).toBeVisible();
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
