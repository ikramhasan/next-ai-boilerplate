import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, signIn, signInAdmin } from "./chat-helpers.mts";

/*
 * What leaves for the analytics provider, from a real browser and the real
 * server, against a stand-in that keeps everything it is sent
 * (analytics-server.mts). The promise: figures and events arrive under the
 * right person, and nothing a user wrote, read or named does, in events,
 * recordings, logs or errors.
 */

test.setTimeout(120_000);

/** One port below the app's (playwright.config.ts). */
let standIn = "";
test.beforeAll(({ baseURL }) => {
  standIn = `http://127.0.0.1:${Number(new URL(baseURL ?? "").port) - 1}`;
});

interface SeenEvent {
  event: string;
  properties: Record<string, unknown>;
}

async function seen(text: string) {
  const response = await fetch(
    `${standIn}/_seen?q=${encodeURIComponent(text)}`,
  );
  return (await response.json()) as {
    count: number;
    total: number;
    paths: Record<string, number>;
    samples: string[];
  };
}

async function eventsOf(id: string): Promise<SeenEvent[]> {
  const response = await fetch(`${standIn}/_events?id=${id}`);
  return (await response.json()) as SeenEvent[];
}

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });

// The SDK sends nothing from an automated browser (nor from a crawler), so
// here the browser says it is an ordinary one. Without this every "sends
// nothing" below would pass whatever the app did.
test.use({
  userAgent:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36",
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "webdriver", {
      get: () => false,
    });
    Object.defineProperty(Navigator.prototype, "userAgentData", {
      get: () => undefined,
    });
  });
});

/** Open a page and wait until its first events are sent: it is recorded. */
async function openRecorded(page: Page, path: string) {
  const sent = page.waitForRequest(
    (request) =>
      request.url().startsWith(standIn) && request.method() === "POST",
  );
  await page.goto(path);
  await sent;
}

let db: Client;
test.beforeAll(async () => {
  db = await database();
});
test.afterAll(async () => {
  await db.end();
});

test("a chat is reported in figures, and none of it in words", async ({
  page,
  context,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "analytics");
  await addCookies(context, session);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      errors.push(message.text());
    }
  });
  const secret = `zebra${Date.now()}quartz`;

  // The recorder is running before anything secret happens.
  await openRecorded(page, "/");
  // A file's name is content; the recorder reads it off the file picker.
  const fileName = `payslip${Date.now()}`;
  const uploaded = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/attachments") && response.status() === 201,
  );
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: `${fileName}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from("figures"),
    });
  await uploaded;
  await expect(page.getByText(fileName).first()).toBeVisible();
  await composer(page).fill(`Remember ${secret} please mock:tool`);
  await composer(page).press("Enter");
  await expect(page).toHaveURL(/\/chat\//);
  const chatId = page.url().split("/chat/")[1]?.split("?")[0] ?? "";
  await expect(page.getByText(secret).first()).toBeVisible();
  // Typed and never sent: a draft is content too.
  const draft = `unsent${Date.now()}`;
  await composer(page).fill(draft);

  // The server's side: the message, its model calls and tools, the answer.
  await expect
    .poll(
      async () => {
        const names = (await eventsOf(session.userId)).map(
          ({ event }) => event,
        );
        return [
          "message_sent",
          "answer_finished",
          "$ai_generation",
          "$ai_span",
          "$ai_trace",
          "$pageview",
          "$identify",
          "$snapshot",
        ].filter((name) => !names.includes(name));
      },
      { timeout: 30_000 },
    )
    .toEqual([]);

  const all = await eventsOf(session.userId);
  const answer = all.find(({ event }) => event === "answer_finished");
  const generation = all.find(
    ({ event, properties }) =>
      event === "$ai_generation" && properties.purpose === "chat",
  );
  expect(generation?.properties.$ai_trace_id).toBe(
    answer?.properties.$ai_trace_id,
  );
  expect(generation?.properties.$ai_session_id).toBe(chatId);
  expect(generation?.properties.$ai_output_tokens).toBeGreaterThan(0);
  expect(generation?.properties).not.toHaveProperty("$ai_input");
  expect(generation?.properties).not.toHaveProperty("$ai_output_choices");
  // The chat's id names an AI session, from the server; nothing the browser
  // sends has it, however deep in an event the SDK put the page's URL.
  const fromBrowser = all.filter(({ properties }) => properties.$lib === "web");
  expect(fromBrowser.length).toBeGreaterThan(0);
  expect(JSON.stringify(fromBrowser)).not.toContain(chatId);

  // Leave the page, so the recording of the finished answer is sent, and
  // see it arrive: the whole page once, then what changed, masked.
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await page.goto("/settings/usage");
  const recording = async () =>
    JSON.stringify(
      (await eventsOf(session.userId)).filter(
        ({ event }) => event === "$snapshot",
      ),
    );
  await expect.poll(recording, { timeout: 30_000 }).toContain('"adds":[{');
  expect(await recording()).toContain("***");

  // What the server did for this page names the page's recording.
  expect((await seen('"key":"sessionId"')).count).toBeGreaterThan(0);

  for (const text of [secret, draft, fileName, session.email]) {
    const found = await seen(text);
    expect(found.total).toBeGreaterThan(0);
    // The address is on the person, set by the server, and nowhere else.
    const allowed = found.samples.filter((sample) =>
      text === session.email ? !sample.includes('"$set":{"email"') : true,
    );
    expect(allowed, `"${text}" left the app`).toEqual([]);
  }
  expect((await seen("UNREADABLE")).samples).toEqual([]);
  expect(errors).toEqual([]);
});

test("code the model runs and files it saves are not sent", async ({
  page,
  context,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "analytics-files");
  await addCookies(context, session);
  await openRecorded(page, "/");
  await composer(page).fill("Give me my sales mock:file");
  await composer(page).press("Enter");
  const request = page.locator('[data-slot="approval-request"]');
  await expect(request).toContainText("upload_local_file", { timeout: 60_000 });
  await request.getByRole("button", { name: "Run", exact: true }).click();
  await expect(
    page.locator('a[data-slot="message-attachment-file"]'),
  ).toContainText("Monthly sales.csv", { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await page.goto("/settings/usage");
  await expect
    .poll(
      async () =>
        JSON.stringify(
          (await eventsOf(session.userId)).filter(
            ({ event }) => event === "$snapshot",
          ),
        ),
      { timeout: 30_000 },
    )
    .toContain("message-attachment-file");
  for (const text of ["upload_local_file", "Monthly sales", "mock-table"]) {
    expect((await seen(text)).samples, `"${text}" left the app`).toEqual([]);
  }
});

test("link tokens and typed addresses stay in the browser", async ({
  page,
}) => {
  const token = `t0ken${Date.now()}`;
  const address = `typed${Date.now()}@example.com`;
  // Each page's speed is measured, and sent when it is left: with its URL.
  for (const path of [
    `/reset-password?token=${token}`,
    `/sign-up?invite=${token}`,
    `/forgot-password?next=/chat/${token}`,
  ]) {
    await page.goto(path);
    await page.mouse.click(5, 5);
    await page.waitForTimeout(3500);
  }
  // The page then names the address it wrote to.
  await page.getByRole("textbox", { name: "Email" }).fill(address);
  const submit = page.locator('main button[type="submit"]');
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await submit.click();
  await expect(page.getByText(address)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  await page.goto("/sign-in");
  await expect
    .poll(async () => (await seen("$web_vitals")).count, { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect
    .poll(async () => (await seen("/forgot-password")).count, {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  expect((await seen(token)).samples).toEqual([]);
  expect((await seen(address)).samples).toEqual([]);
});

test("moving into the admin area records nothing of it", async ({
  page,
  context,
  baseURL,
}) => {
  const admin = await signInAdmin(db, baseURL ?? "", "analytics-admin");
  await addCookies(context, admin);
  await openRecorded(page, "/");
  await page.getByRole("button", { name: /^Account: / }).click();
  // Without a page load: the recorder is running when the page changes.
  await page.evaluate(() => {
    (window as { stayed?: boolean }).stayed = true;
  });
  await page.getByRole("menuitem", { name: "Admin" }).click();
  await expect(page.locator('[data-slot="admin-stat"]').first()).toBeVisible();
  expect(
    await page.evaluate(() => (window as { stayed?: boolean }).stayed),
  ).toBe(true);
  await page.waitForTimeout(3000);
  await page.goto("/settings/usage");
  await page.waitForTimeout(3000);
  expect((await seen("admin-stat")).samples).toEqual([]);
  expect((await seen("/admin")).samples).toEqual([]);
});

test("a recording shows what is marked readable, and only that", async ({
  page,
}) => {
  // The proof that the search above would find readable text: the sign-in
  // card is marked readable, the rest of the page and the field are not.
  await page.goto("/sign-in");
  const heading = await page.getByRole("heading", { level: 1 }).innerText();
  const typed = `typed${Date.now()}@example.com`;
  await page.getByRole("textbox", { name: "Email" }).fill(typed);
  await page.waitForTimeout(3000);
  await page.goto("/sign-up");
  await expect
    .poll(async () => (await seen(`"textContent":"${heading}"`)).count, {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  expect((await seen(typed)).samples).toEqual([]);
});

test("a shared chat's page and pages off the list send nothing", async ({
  page,
}) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(standIn)) {
      sent.push(request.url());
    }
  });
  await page.goto("/storyboard");
  await page.waitForTimeout(8000);
  await page.mouse.click(5, 5);
  await page.waitForTimeout(4000);
  expect(sent).toEqual([]);
  // The same browser on a listed page does send: the silence was ours.
  await page.goto("/sign-in");
  await expect.poll(() => sent.length, { timeout: 30_000 }).toBeGreaterThan(0);
});

test("signing in on a used browser starts a new person", async ({
  page,
  context,
  baseURL,
}) => {
  const id = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) =>
        /^ph_.*_posthog$/.test(name),
      );
      return key
        ? (
            JSON.parse(localStorage.getItem(key) ?? "{}") as {
              distinct_id?: string;
            }
          ).distinct_id
        : undefined;
    });
  const first = await signIn(db, baseURL ?? "", "analytics-a");
  await addCookies(context, first);
  await page.goto("/");
  await expect.poll(id, { timeout: 30_000 }).toBe(first.userId);
  await context.clearCookies({ name: /session/ });
  await page.goto("/sign-in");
  await expect.poll(id, { timeout: 30_000 }).not.toBe(first.userId);
  const anonymous = await id();
  expect(anonymous).toBeTruthy();
  // A visitor who has not signed in keeps their id from page to page.
  await page.goto("/sign-up");
  await page.waitForTimeout(4000);
  expect(await id()).toBe(anonymous);
});
