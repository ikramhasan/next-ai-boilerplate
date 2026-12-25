import { type BrowserContext, expect, test } from "@playwright/test";
import type { Client } from "pg";
import { expectAccessible } from "./accessibility.mts";
import { addCookies } from "./admin-helpers.mts";
import {
  ChatClient,
  database,
  type Session,
  signIn,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Accessibility of the main screens as people meet them, with real data and
 * the app shell around them. Every component and page state on its own is
 * checked in storyboard.spec.ts.
 */

test.setTimeout(90_000);

let db: Client;
let session: Session;
let chatId: string;

test.beforeAll(async ({ baseURL }) => {
  test.setTimeout(90_000);
  db = await database();
  session = await signIn(db, baseURL ?? "", "accessibility");
  chatId = crypto.randomUUID();
  const turn = await new ChatClient(session).send(chatId, "Hi mock:markdown");
  expect(turn.status).toBe(200);
  await waitForIdle(db, chatId);
});

test.afterAll(async () => {
  await db.end();
});

// Both languages and both themes, without every combination of them.
const LOOKS = [
  {
    locale: "en",
    colorScheme: "light",
    options: /^Options for /,
    share: /^Share/,
    email: "Email",
    invite: "Email addresses to invite",
    name: "Name",
  },
  {
    locale: "bn",
    colorScheme: "dark",
    options: /-এর অপশন$/,
    share: /^শেয়ার করুন/,
    email: "ইমেইল",
    invite: "যাদের আমন্ত্রণ জানাবেন তাদের ইমেইল ঠিকানা",
    name: "নাম",
  },
] as const;

for (const look of LOOKS) {
  const { locale, colorScheme } = look;
  test.describe(`${locale}, ${colorScheme}`, () => {
    test.use({ colorScheme, contextOptions: { reducedMotion: "reduce" } });

    const speak = (context: BrowserContext, url = "") =>
      context.addCookies([{ name: "app_locale", value: locale, url }]);

    test("signing in", async ({ page, baseURL }) => {
      await speak(page.context(), baseURL);
      await page.goto("/sign-in");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByLabel(look.email)).toBeVisible();
      await expectAccessible(page);
    });

    test("a chat, its share dialog and settings", async ({ page, baseURL }) => {
      // The account's language wins over the browser's.
      await db.query('update "user" set locale = $1 where id = $2', [
        locale,
        session.userId,
      ]);
      await addCookies(page.context(), session);
      await speak(page.context(), baseURL);
      await page.goto(`/chat/${chatId}`);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(
        page.locator('[data-role="assistant"]').filter({ visible: true }),
      ).toBeVisible();
      await expectAccessible(page);

      const options = page
        .locator(`[data-chat-id="${chatId}"]`)
        .filter({ visible: true })
        .getByRole("button", { name: look.options });
      const share = page.getByRole("menuitem", { name: look.share });
      // Until the page has hydrated a click does nothing.
      await expect(async () => {
        if (!(await share.isVisible())) {
          await options.click();
        }
        await expect(share).toBeVisible({ timeout: 2000 });
      }).toPass();
      await share.click();
      await expect(
        page.getByRole("dialog").getByRole("textbox", { name: look.invite }),
      ).toBeVisible();
      await expectAccessible(page);

      await page.goto("/settings");
      await expect(
        page.getByRole("textbox", { name: look.name, exact: true }),
      ).toBeVisible();
      await expectAccessible(page);
    });
  });
}
