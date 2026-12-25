import { type BrowserContext, expect, test } from "@playwright/test";
import type { Client } from "pg";
import {
  CAPTCHA,
  database,
  resetSignInLimits,
  type Session,
  signIn,
} from "./chat-helpers.mts";

/*
 * The email about a new device and its link, as the owner goes through it:
 * signed out in the browser they read it in, opening the link, signing the
 * device out, and on to the password reset. The rules of what is new and
 * what an intruder can do are in integration/sign-in-alerts.test.ts.
 */

const MAILPIT = "http://127.0.0.1:54333/api/v1";

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/** Sign in from a browser that was never used; returns its cookies. */
async function signInElsewhere(context: BrowserContext, session: Session) {
  await resetSignInLimits(db);
  const response = await context.request.post(
    `${session.baseURL}/api/auth/sign-in/email`,
    {
      headers: { origin: session.baseURL, "x-captcha-response": CAPTCHA },
      data: { email: session.email, password: session.password },
    },
  );
  expect(response.ok()).toBe(true);
}

/** The link in the email, once it arrived. */
async function alertLink(email: string): Promise<string> {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const search = await fetch(
        `${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}" subject:"New sign-in"`)}`,
      );
      const { messages } = (await search.json()) as {
        messages: { ID: string }[];
      };
      if (messages[0]) {
        const detail = await fetch(`${MAILPIT}/message/${messages[0].ID}`);
        const { Text } = (await detail.json()) as { Text: string };
        link = Text.match(/https?:\/\/\S+\/sign-in-alert\?\S+/)?.[0];
      }
      return link;
    })
    .toBeTruthy();
  return link ?? "";
}

test("a new device is emailed about, and the link signs only it out", async ({
  browser,
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  const owner = await signIn(db, baseURL ?? "", "sign-in-alert");
  const elsewhere = await browser.newContext();
  await signInElsewhere(elsewhere, owner);
  const signedIn = async () =>
    (
      await elsewhere.request.get(`${owner.baseURL}/api/auth/get-session`)
    ).json();

  await page.goto(await alertLink(owner.email));
  await expect(
    page.getByRole("heading", { name: "Sign out this device?" }),
  ).toBeVisible();
  await expect(page.getByRole("listitem")).toContainText(/Chrome on \w+/);
  // Opening it did nothing.
  expect(await signedIn()).not.toBeNull();

  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Signed out" })).toBeFocused();
  expect(await signedIn()).toBeNull();
  const own = await fetch(`${owner.baseURL}/api/auth/get-session`, {
    headers: { cookie: owner.cookie },
  });
  expect(await own.json()).not.toBeNull();

  await page.getByRole("link", { name: "Reset password" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  expect(problems).toEqual([]);
  await elsewhere.close();
});

test("a link we did not send says so", async ({ page }) => {
  await page.goto("/sign-in-alert?token=nonsense");
  await expect(
    page.getByRole("heading", { name: "This link does not work" }),
  ).toBeVisible();
});
