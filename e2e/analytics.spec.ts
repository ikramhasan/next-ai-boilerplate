import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies, letTimePass } from "./admin-helpers.mts";
import {
  ChatClient,
  database,
  signIn,
  signInAdmin,
  totp,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * What leaves for the analytics provider, from a real browser and the real
 * server, against a stand-in that keeps everything it is sent
 * (analytics-server.mts). The promise: figures and events arrive under the
 * right person, and nothing a user wrote, read or named does in events, logs
 * or errors. A recording shows the screen, without passwords, codes, keys
 * and link tokens.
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

async function seen(text: string, where: "recordings" | "rest" | "" = "") {
  const response = await fetch(
    `${standIn}/_seen?q=${encodeURIComponent(text)}&in=${where}`,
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

/** The text a recording has in the slots of a code field. */
function slotTexts(recording: unknown): string[] {
  const slots = new Set<unknown>();
  const texts: { parent: unknown; text: string }[] = [];
  const walk = (value: unknown, parent?: unknown) => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        walk(entry, parent);
      }
      return;
    }
    if (typeof value !== "object" || value === null) {
      return;
    }
    const node = value as Record<string, unknown>;
    const attributes = node.attributes as Record<string, unknown> | undefined;
    if (attributes?.["data-slot"] === "input-otp-slot-value") {
      slots.add(node.id);
    }
    if (typeof node.textContent === "string") {
      texts.push({ parent, text: node.textContent });
    }
    for (const entry of Object.values(node)) {
      walk(entry, node.parentId ?? node.id ?? parent);
    }
  };
  walk(recording);
  return texts
    .filter(({ parent }) => slots.has(parent))
    .map(({ text }) => text);
}

let db: Client;
test.beforeAll(async () => {
  db = await database();
});
test.afterAll(async () => {
  await db.end();
});

test("a chat is reported in figures, its words in the recording only", async ({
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
  // A recording: its name, and what was said in it (the mock's script).
  const recordingName = `voicemail${Date.now()}`;
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: `${recordingName}.wav`,
      mimeType: "audio/wav",
      buffer: readFileSync("test-fixtures/recordings/voice.wav"),
    });
  await expect(
    page.locator(`[data-attachment="${recordingName}.wav"]`),
  ).toContainText("Audio ·", { timeout: 20_000 });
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
  // (The recording's markup may: it shows the chat itself.)
  const fromBrowser = all.filter(
    ({ event, properties }) =>
      properties.$lib === "web" && event !== "$snapshot",
  );
  expect(fromBrowser.length).toBeGreaterThan(0);
  expect(JSON.stringify(fromBrowser)).not.toContain(chatId);

  // Leave the page, so the recording of the finished answer is sent, and
  // see it arrive: the whole page once, then what changed, readable.
  await expect(page.getByRole("button", { name: "Stop" })).toHaveCount(0);
  await page.goto("/settings/usage");
  const recording = async () =>
    JSON.stringify(
      (await eventsOf(session.userId)).filter(
        ({ event }) => event === "$snapshot",
      ),
    );
  await expect.poll(recording, { timeout: 30_000 }).toContain('"adds":[{');
  for (const text of [secret, draft, fileName, recordingName]) {
    await expect.poll(recording, { timeout: 30_000 }).toContain(text);
  }

  // What the server did for this page names the page's recording.
  expect((await seen('"key":"sessionId"')).count).toBeGreaterThan(0);

  for (const text of [
    secret,
    draft,
    fileName,
    recordingName,
    "fourteenth of March",
    session.email,
  ]) {
    const found = await seen(text, "rest");
    expect(found.total).toBeGreaterThan(0);
    // The address is on the person, set by the server, and nowhere else.
    const allowed = found.samples.filter((sample) =>
      text === session.email ? !sample.includes('"$set":{"email"') : true,
    );
    expect(allowed, `"${text}" is outside the recording`).toEqual([]);
  }
  expect((await seen("UNREADABLE")).samples).toEqual([]);
  expect(errors).toEqual([]);
});

test("code the model runs and files it saves are in the recording only", async ({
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
    .toContain("Monthly sales");
  for (const text of ["upload_local_file", "Monthly sales", "mock-table"]) {
    expect((await seen(text, "rest")).samples, text).toEqual([]);
  }
});

test("a user's own server is in the recording only, its key nowhere", async ({
  page,
  context,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "analytics-server");
  await addCookies(context, session);
  const name = `Desk ${Date.now()}`;
  const key = `walrus${Date.now()}`;
  await openRecorded(page, "/connections");
  await page.getByRole("button", { name: "Add server" }).click();
  const dialog = page.getByRole("dialog");
  // The scripted server, two ports below the app's (playwright.config.ts).
  const port = Number(new URL(baseURL ?? "").port) - 2;
  await dialog.getByLabel("Address").fill(`http://127.0.0.1:${port}/modern`);
  await dialog.getByRole("button", { name: "Advanced" }).click();
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Add header" }).click();
  await dialog.getByLabel("Header name").fill("X-Desk-Pass");
  await dialog.getByLabel("Header value").fill(key);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await page.goto("/");
  await expect(async () => {
    await composer(page).fill("Note it mock:server:create_note");
    await expect(
      page.getByRole("button", { name: "Send message" }),
    ).toBeEnabled({ timeout: 500 });
  }).toPass();
  await composer(page).press("Enter");
  const request = page.locator('[data-slot="approval-request"]');
  await expect(request).toContainText("Milk and bread", { timeout: 60_000 });
  await request.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Your server answered (done)")).toBeVisible({
    timeout: 60_000,
  });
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
    .toContain(name);
  for (const text of [name, "X-Desk-Pass", "Milk and bread", "create_note"]) {
    expect((await seen(text, "rest")).samples, text).toEqual([]);
  }
  expect((await seen(key)).samples).toEqual([]);
});

test("why a plan was cancelled is an event, its words are nowhere", async ({
  page,
  context,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "analytics-cancel");
  await addCookies(context, session);
  await openRecorded(page, "/settings/billing");
  await page.getByRole("button", { name: "Upgrade to Plus" }).click();
  await page.getByRole("button", { name: /^Pay / }).click();
  // The page cleans its URL once its handlers are attached.
  await expect(page).toHaveURL(/\/settings\/billing$/);
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Cancel plan" }).click();
  const dialog = page.getByRole("alertdialog");
  const recording = async () =>
    JSON.stringify(
      (await eventsOf(session.userId)).filter(
        ({ event }) => event === "$snapshot",
      ),
    );
  // The checkout loaded the page anew: this one is recorded before typing.
  await expect
    .poll(recording, { timeout: 30_000 })
    .toContain("Why are you cancelling?");
  const words = `leaving${Date.now()}`;
  await dialog.getByRole("button", { name: "Too expensive" }).click();
  await dialog.getByRole("textbox").fill(words);
  await dialog.getByRole("button", { name: "Cancel plan" }).click();
  await expect(page.locator('[data-state="ending"]').first()).toBeVisible();
  await page.goto("/settings/usage");
  await expect
    .poll(
      async () =>
        (await eventsOf(session.userId)).find(
          ({ event }) => event === "cancel_reason_given",
        )?.properties,
      { timeout: 30_000 },
    )
    .toMatchObject({ product: "plus", reasons: ["price"], commented: true });
  // The typing was recorded, as stars.
  await expect
    .poll(recording, { timeout: 30_000 })
    .toContain("*".repeat(words.length));
  expect((await seen(words)).samples).toEqual([]);
});

test("link tokens stay in the browser, typed addresses in the recording", async ({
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
    await letTimePass(page, 3500);
  }
  // The page then names the address it wrote to.
  await page.getByRole("textbox", { name: "Email" }).fill(address);
  const submit = page.locator('main button[type="submit"]');
  await expect(submit).toBeEnabled({ timeout: 20_000 });
  await submit.click();
  await expect(page.getByText(address)).toBeVisible({ timeout: 20_000 });
  await letTimePass(page, 2500);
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
  expect((await seen(address, "recordings")).count).toBeGreaterThan(0);
  expect((await seen(address, "rest")).samples).toEqual([]);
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
  await letTimePass(page, 3000);
  await page.goto("/settings/usage");
  await letTimePass(page, 3000);
  expect((await seen("admin-stat")).samples).toEqual([]);
  expect((await seen("/admin")).samples).toEqual([]);
});

test("a recording is readable and styled, without the password", async ({
  page,
}) => {
  await openRecorded(page, "/sign-in");
  const heading = await page.getByRole("heading", { level: 1 }).innerText();
  const typed = `typed${Date.now()}@example.com`;
  const password = `hunter${Date.now()}zebra`;
  await page.getByRole("textbox", { name: "Email" }).fill(typed);
  const field = page.locator('input[name="password"]');
  await field.fill(password);
  // Made readable on the screen, and typed in while it is.
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await field.pressSequentially("tail");
  // Typed after the password: once this has arrived, so would it have.
  const later = `later${Date.now()}@example.com`;
  await page.getByRole("textbox", { name: "Email" }).fill(later);
  await letTimePass(page, 3000);
  await page.goto("/sign-up");
  for (const text of [`"textContent":"${heading}"`, typed, later]) {
    await expect
      .poll(async () => (await seen(text, "recordings")).count, {
        timeout: 30_000,
      })
      .toBeGreaterThan(0);
  }
  expect((await seen(typed, "rest")).samples).toEqual([]);
  expect((await seen(password)).samples).toEqual([]);
  // The stylesheets travel in the recording: emptied, it has no styling.
  expect((await seen('"_cssText":"')).count).toBeGreaterThan(0);
  expect((await seen('"_cssText":""')).samples).toEqual([]);
});

test("two-factor secrets are not in the recording", async ({
  page,
  context,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "analytics-2fa");
  await addCookies(context, session);
  await openRecorded(page, "/settings/security");
  await page.getByRole("button", { name: "Set up" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="password"]').fill(session.password);
  await dialog.locator('button[type="submit"]').click();
  await dialog.locator("summary").click();
  const shown = (await dialog.locator("code").textContent()) ?? "";
  expect(shown.length).toBeGreaterThan(20);
  const drawing = await dialog
    .locator('svg[role="img"] path')
    .getAttribute("d");
  expect(drawing).toBeTruthy();
  // Each digit is a node of its own: read what the slots hold.
  await dialog.getByLabel("Code from the app").fill("73915");
  const slots = async () =>
    slotTexts(
      (await eventsOf(session.userId)).filter(
        ({ event }) => event === "$snapshot",
      ),
    );
  await expect.poll(async () => (await slots()).length).toBeGreaterThan(4);
  expect(new Set(await slots())).toEqual(new Set(["*"]));
  await dialog
    .getByLabel("Code from the app")
    .fill(totp(shown.replace(/\s/g, "")));
  const title = "Two-factor authentication is on";
  await expect(dialog.getByRole("heading", { name: title })).toBeVisible();
  const codes = await dialog.locator("li").allTextContents();
  expect(codes.length).toBeGreaterThan(5);
  await letTimePass(page, 3000);
  await page.goto("/settings/usage");
  // The dialog was recorded; what was secret in it was not.
  await expect
    .poll(async () => (await seen(title, "recordings")).count, {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
  for (const text of [
    shown,
    shown.replace(/\s/g, ""),
    (drawing ?? "").slice(0, 200),
    session.password,
    ...codes,
  ]) {
    expect((await seen(text)).samples, text).toEqual([]);
  }
});

test("a shared chat opened from the app is not recorded", async ({
  page,
  context,
  baseURL,
}) => {
  const owner = await signIn(db, baseURL ?? "", "analytics-owner");
  const viewer = await signIn(db, baseURL ?? "", "analytics-viewer");
  const chatId = crypto.randomUUID();
  const words = `owner${Date.now()}words`;
  await new ChatClient(owner).send(chatId, `About ${words}`);
  await waitForIdle(db, chatId);
  // Its title is on the viewer's list, which is recorded.
  const title = `Listed ${Date.now()}`;
  await db.query("update chat set title = $1 where id = $2", [title, chatId]);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id)
     select id, user_id, selected_leaf_id from chat where id = $1
     returning id`,
    [chatId],
  );
  await db.query(
    "insert into chat_share_recipient (share_id, email) values ($1, $2)",
    [rows[0]?.id, viewer.email.toLowerCase()],
  );
  await addCookies(context, viewer);
  await openRecorded(page, "/shared");
  // The recorder sends nothing before the user does something, and starts
  // some time after the first events: a click before that is not seen.
  await expect
    .poll(
      async () => {
        await page.mouse.click(5, 5);
        return (await seen(title, "recordings")).count;
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(0);
  // Without loading a page: the recorder runs until the new one says stop.
  await page.locator('[data-slot="shared-with-me"] a').first().click();
  await expect(page).toHaveURL(/\/share\//);
  await expect(page.getByText(words).first()).toBeVisible();
  await page.mouse.click(5, 5);
  await letTimePass(page, 3000);
  // Back on a recorded page, everything still held is sent.
  await page.goto("/settings/usage");
  await letTimePass(page, 4000);
  expect((await seen(words)).samples).toEqual([]);
});

test("pages off the list send nothing", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith(standIn)) {
      sent.push(request.url());
    }
  });
  await page.goto("/storyboard");
  await letTimePass(page, 8000);
  await page.mouse.click(5, 5);
  await letTimePass(page, 4000);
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
  await letTimePass(page, 4000);
  expect(await id()).toBe(anonymous);
});
