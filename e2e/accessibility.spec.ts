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
  { locale: "en", colorScheme: "light", share: "Share", email: "Email" },
  { locale: "bn", colorScheme: "dark", share: "শেয়ার করুন", email: "ইমেইল" },
] as const;

for (const { locale, colorScheme, share, email } of LOOKS) {
  test.describe(`${locale}, ${colorScheme}`, () => {
    test.use({ colorScheme, contextOptions: { reducedMotion: "reduce" } });

    const speak = (context: BrowserContext, url = "") =>
      context.addCookies([{ name: "app_locale", value: locale, url }]);

    test("signing in", async ({ page, baseURL }) => {
      await speak(page.context(), baseURL);
      await page.goto("/sign-in");
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(page.getByLabel(email)).toBeVisible();
      await expectAccessible(page);
    });

    test("a chat, its share dialog and settings", async ({ page, baseURL }) => {
      await addCookies(page.context(), session);
      // After the session's cookies, which name the language it began in.
      await speak(page.context(), baseURL);
      await page.goto(`/chat/${chatId}`);
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
      await expect(
        page.locator('[data-role="assistant"]').filter({ visible: true }),
      ).toBeVisible();
      await expectAccessible(page);

      await expect(async () => {
        await page.getByRole("button", { name: share }).first().click();
        await expect(page.getByRole("dialog")).toBeVisible({ timeout: 1000 });
      }).toPass();
      await expectAccessible(page);

      await page.goto("/settings");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectAccessible(page);
    });
  });
}
