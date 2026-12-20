import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { ADMIN_READY, addCookies, passSudo } from "./admin-helpers.mts";
import {
  type AdminSession,
  database,
  signIn,
  signInAdmin,
} from "./chat-helpers.mts";

/*
 * Announcements, end to end: an admin publishes one from the settings
 * page, every signed-in user sees it in their language until they close
 * it (on every device), and the admin ends it. An announcement shows to
 * everyone, so this file runs with the app switches (their own Playwright
 * project, alone, after every other test) and always ends what it starts.
 */

test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

let db: Client;
let admin: AdminSession;

const ENGLISH = `Maintenance tonight at 22:00 ${crypto.randomUUID().slice(0, 6)}`;
const BENGALI = "আজ রাত ১০টায় রক্ষণাবেক্ষণ";

test.beforeAll(async ({ baseURL }) => {
  db = await database();
  admin = await signInAdmin(db, baseURL ?? "", "announce");
  await db.query(
    "update announcement set ended_at = now() where ended_at is null",
  );
});

test.afterAll(async () => {
  // Whatever happened, nothing is left in front of everyone.
  await db.query(
    "update announcement set ended_at = now() where ended_at is null",
  );
  await db.end();
});

async function openForm(page: Page) {
  await page.goto("/admin/settings", ADMIN_READY);
  await page.getByRole("button", { name: "New announcement" }).click();
  return page.getByRole("dialog", { name: "New announcement" });
}

test("an admin publishes, users see it in their language and close it, the admin ends it", async ({
  browser,
  baseURL,
}) => {
  const adminContext = await browser.newContext();
  await addCookies(adminContext, admin);
  const adminPage = await adminContext.newPage();

  // A link that is neither https nor a path here is refused.
  let form = await openForm(adminPage);
  await form.getByLabel("English").fill("Bad link");
  await form.getByLabel(/^Link/).fill("javascript:alert(1)");
  await form.getByRole("button", { name: "Publish" }).click();
  await passSudo(
    adminPage,
    admin.password,
    form.getByText("Use an https:// address or a path on this site"),
  );
  await form.getByRole("button", { name: "Cancel" }).click();
  expect(
    (await db.query("select 1 from announcement where ended_at is null"))
      .rowCount,
  ).toBe(0);

  form = await openForm(adminPage);
  await form.getByRole("button", { name: "Warning" }).click();
  await form.getByLabel("English").fill(ENGLISH);
  await form.getByLabel(/^বাংলা/).fill(BENGALI);
  await form.getByLabel(/^Link/).fill("/settings");
  await form.getByRole("button", { name: "Publish" }).click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText("Announcement published", { exact: true }),
  );
  // The settings page shows it as users see it, without a close button.
  const preview = adminPage.locator('[data-slot="announcement"]');
  await expect(preview).toContainText(ENGLISH);
  await expect(preview.getByRole("button", { name: "Dismiss" })).toHaveCount(0);

  // A user sees it on every page of the app, links through, and closes it.
  const user = await signIn(db, baseURL ?? "", "announce-user");
  const userContext = await browser.newContext();
  await addCookies(userContext, user);
  const page = await userContext.newPage();
  // Loaded and hydrated before the first click.
  await page.goto("/", ADMIN_READY);
  const banner = page.getByRole("region", { name: "Announcement" });
  await expect(banner).toContainText(ENGLISH);
  await expect(banner).toHaveAttribute("data-tone", "warning");
  await expect(banner.getByRole("link")).toHaveAttribute("href", "/settings");
  await banner.getByRole("link").click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(banner).toContainText(ENGLISH);
  await banner.getByRole("button", { name: "Dismiss" }).click();
  await expect(banner).toHaveCount(0);
  // Closed across client navigation and reloads, and for the account.
  await page.getByRole("link", { name: "Security" }).click();
  await expect(page).toHaveURL(/\/settings\/security$/);
  await expect(banner).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (
          await db.query(
            "select 1 from announcement_dismissal where user_id = $1",
            [user.userId],
          )
        ).rowCount,
    )
    .toBe(1);
  await page.reload();
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(banner).toHaveCount(0);
  await userContext.close();

  // On a phone it sits in the flow: the page below stays visible and
  // clickable. Closing it from the keyboard hands focus to the page.
  const phoneUser = await signIn(db, baseURL ?? "", "announce-phone");
  const phoneContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await addCookies(phoneContext, phoneUser);
  const phone = await phoneContext.newPage();
  await phone.goto("/settings", ADMIN_READY);
  const phoneBanner = phone.getByRole("region", { name: "Announcement" });
  await expect(phoneBanner).toContainText(ENGLISH);
  const security = phone.getByRole("link", { name: "Security" });
  const bannerBox = await phoneBanner.boundingBox();
  const tabBox = await security.boundingBox();
  expect(
    bannerBox && tabBox && bannerBox.y + bannerBox.height,
  ).toBeLessThanOrEqual(tabBox?.y ?? 0);
  await phoneBanner.getByRole("button", { name: "Dismiss" }).focus();
  await phone.keyboard.press("Enter");
  await expect(phoneBanner).toHaveCount(0);
  expect(await phone.evaluate(() => document.activeElement?.tagName)).toBe(
    "MAIN",
  );
  await security.click();
  await expect(phone).toHaveURL(/\/settings\/security$/);
  await phoneContext.close();

  // Another user reading in Bengali gets the Bengali line.
  const reader = await signIn(db, baseURL ?? "", "announce-bn");
  // The account's saved language wins over the browser's (`LocaleSync`
  // reloads into it): sign-up saved English, so save Bengali, or the page
  // turns English under the assertion.
  await db.query(`update "user" set locale = 'bn' where id = $1`, [
    reader.userId,
  ]);
  const readerContext = await browser.newContext();
  await addCookies(readerContext, reader);
  await readerContext.addCookies([
    { name: "app_locale", value: "bn", url: reader.baseURL },
  ]);
  const readerPage = await readerContext.newPage();
  await readerPage.goto("/");
  const bnBanner = readerPage.getByRole("region", { name: "ঘোষণা" });
  await expect(bnBanner).toContainText(BENGALI);

  // The admin ends it: gone for everyone on their next load.
  await adminPage.getByRole("button", { name: "End", exact: true }).click();
  await adminPage
    .getByRole("dialog")
    .getByRole("button", { name: "End announcement" })
    .click();
  await passSudo(
    adminPage,
    admin.password,
    adminPage.getByText("Announcement ended", { exact: true }),
  );
  await expect(adminPage.getByText("No announcement")).toBeVisible();
  await readerPage.reload();
  await expect(readerPage.getByRole("textbox").first()).toBeVisible();
  await expect(bnBanner).toHaveCount(0);
  await readerContext.close();

  const { rows } = await db.query<{ action: string }>(
    "select action from admin_event where actor_user_id = $1 order by created_at",
    [admin.userId],
  );
  expect(rows.map((row) => row.action)).toEqual([
    "announcement.publish",
    "announcement.end",
  ]);
  await adminContext.close();
});
