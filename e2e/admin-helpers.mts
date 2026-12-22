import { type BrowserContext, expect, type Page } from "@playwright/test";
import type { Session } from "./chat-helpers.mts";

/*
 * Browser helpers for the admin UI tests: a signed-in context from an HTTP
 * session, and the password prompt every admin action may ask for.
 */

/**
 * `goto` options for admin pages: wait for the network to settle (the
 * page's scripts loaded and hydrated) before clicking, or the first click
 * can land before React has attached its handlers.
 */
export const ADMIN_READY = { waitUntil: "networkidle" } as const;

/**
 * Lets time pass, to show that something does not happen in it. Never to
 * give something time to happen: how long that takes depends on the
 * machine, so wait for the thing itself (`expect(...)`, `expect.poll`).
 */
export async function letTimePass(page: Page, ms: number) {
  // biome-ignore lint/suspicious/noPlaywrightWaitForTimeout: nothing to wait for is the point; the one place allowed to.
  await page.waitForTimeout(ms);
}

export async function addCookies(context: BrowserContext, session: Session) {
  await context.addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
}

/**
 * After an admin confirms an action: if the server wants the password
 * (none confirmed in the last 10 minutes), type it in the shared password
 * dialog. Resolves once `done` (the outcome) is visible.
 */
export async function passSudo(
  page: Page,
  password: string,
  done: ReturnType<Page["getByText"]>,
) {
  const prompt = page.getByRole("dialog", { name: "Confirm it's you" });
  await expect(prompt.or(done).first()).toBeVisible();
  if (await prompt.isVisible()) {
    await prompt.getByLabel("Password", { exact: true }).fill(password);
    await prompt.getByRole("button", { name: "Confirm" }).click();
  }
  await expect(done).toBeVisible();
}
