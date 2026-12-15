import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Languages: the browser's language picks one at first, a choice is kept
 * (cookie for the browser, `user.locale` for the account), follows the
 * account to another browser, and every page, the 404 included, renders
 * in it with Bengali digits. URLs never carry the language.
 */

test.setTimeout(90_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

test.describe("a Bengali browser", () => {
  test.use({ locale: "bn-BD" });

  test("gets Bengali pages and a Bengali 404, at the same URLs", async ({
    page,
  }) => {
    const problems = watchConsole(page);
    await page.goto("/sign-in");
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "bn");
    await expect(
      page.getByRole("heading", { level: 1, name: "সাইন ইন" }),
    ).toBeVisible();

    expect(problems).toEqual([]);

    const missing = await page.goto("/this-page-does-not-exist");
    expect(missing?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "পেজটি পাওয়া যায়নি" }),
    ).toBeVisible();
    // Bengali digits.
    await expect(page.getByText("৪০৪")).toBeVisible();
    // The browser reports the 404 document itself; nothing else.
    expect(problems).toEqual([
      "Failed to load resource: the server responded with a status of 404 (Not Found)",
    ]);
  });

  test("can switch to English before signing in, and keeps it", async ({
    page,
    context,
  }) => {
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "ভাষা" }).click();
    await page.getByRole("menuitemradio", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("heading", { level: 1, name: "Sign in" }),
    ).toBeVisible();
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === "app_locale")?.value).toBe("en");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

test("a signed-in choice is saved to the account and follows it to another browser", async ({
  browser,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const session = await signIn(db, base, "i18n");
  const first = await browser.newContext();
  await addCookies(first, session);
  const page = await first.newPage();
  const problems = watchConsole(page);

  await page.goto("/settings");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "বাংলা" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("region", { name: "ভাষা" })).toBeVisible();
  const saved = await db.query<{ locale: string | null }>(
    `select locale from "user" where id = $1`,
    [session.userId],
  );
  expect(saved.rows[0]?.locale).toBe("bn");
  expect(problems).toEqual([]);
  await first.close();

  // Another browser with the same account and an English cookie: the
  // account's language wins once a signed-in page loads. A phone, where the
  // sidebar (a drawer) is not mounted until opened.
  const second = await browser.newContext({
    locale: "en-US",
    viewport: { width: 390, height: 844 },
  });
  await addCookies(second, session);
  await second.addCookies([
    { name: "app_locale", value: "en", url: session.baseURL },
  ]);
  const other = await second.newPage();
  await other.goto("/");
  await expect(other.locator("html")).toHaveAttribute("lang", "bn");
  await expect(other.getByRole("textbox", { name: "বার্তা" })).toBeVisible();
  await second.close();
});
