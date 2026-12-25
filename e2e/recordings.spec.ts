import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Audio and video files in the composer (production build, `AI_MOCK=true`:
 * the real upload, storage and worker, with the scripted provider of
 * `src/lib/transcription/mock-provider.ts`).
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

const WAV = readFileSync("test-fixtures/recordings/voice.wav");

/** A WAV; `script` picks the mock provider's behaviour. */
const recording = (name: string, script = "") => ({
  name,
  mimeType: "audio/wav",
  buffer: Buffer.concat([WAV, Buffer.from(script)]),
});

/**
 * A transcription is the scripted work (1.5 s) plus the worker's and the
 * page's next look at it: more than the default 5 seconds on a busy machine.
 */
const TRANSCRIBED = { timeout: 20_000 };

const card = (page: Page, name: string) =>
  page.locator(`[data-attachment="${name}"]`);
const send = (page: Page) => page.getByRole("button", { name: "Send message" });
const field = (page: Page) => page.getByRole("textbox", { name: "Message" });

async function open(page: Page, baseURL: string | undefined, label: string) {
  const session = await signIn(db, baseURL ?? "", label);
  await addCookies(page.context(), session);
  await page.goto("/", { waitUntil: "networkidle" });
  return session;
}

const attach = (page: Page, ...files: ReturnType<typeof recording>[]) =>
  page.locator('input[type="file"]').first().setInputFiles(files);

/** The user's transcription charges: how many, and those still open. */
async function charges(userId: string) {
  const { rows } = await db.query<{ calls: string; open: string }>(
    "select count(*) as calls, count(*) filter (where status = 'started') as open from model_call where user_id = $1 and purpose = 'transcription'",
    [userId],
  );
  return { calls: Number(rows[0]?.calls), open: Number(rows[0]?.open) };
}

test("a recording is transcribed, survives a reload, and is read by the model", async ({
  page,
  baseURL,
}) => {
  const session = await open(page, baseURL, "recording");
  await attach(page, recording("standup.wav", "mock:slow"));
  await expect(card(page, "standup.wav")).toContainText("Transcribing…");
  await field(page).fill("What was decided?");
  // The message waits for the transcript.
  await expect(send(page)).toBeDisabled();

  await page.reload({ waitUntil: "networkidle" });
  await expect(card(page, "standup.wav")).toContainText("Transcribing…");
  await expect(field(page)).toHaveValue("What was decided?");
  await expect(send(page)).toBeDisabled();
  await expect(card(page, "standup.wav")).toContainText("Audio ·", {
    timeout: 45_000,
  });
  expect(await charges(session.userId)).toEqual({ calls: 1, open: 0 });

  await send(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(
    page.locator('[data-role="assistant"]').filter({ visible: true }).last(),
  ).toContainText("1 attachment");
  const chip = page
    .locator('[data-role="user"]')
    .filter({ visible: true })
    .getByRole("link", { name: /standup/ });
  await expect(chip).toBeVisible();
  const download = await page.request.get(
    (await chip.getAttribute("href")) ?? "",
  );
  expect(download.headers()["content-type"]).toBe("audio/wav");
  expect(download.headers()["content-disposition"]).toMatch(/^attachment/);
  expect(await download.body()).toEqual(
    recording("standup.wav", "mock:slow").buffer,
  );
  // Sent: it does not come back into the next message.
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(card(page, "standup.wav")).toHaveCount(0);
});

test("a recording and a long paste wait in one draft and are sent together", async ({
  page,
  baseURL,
}) => {
  await open(page, baseURL, "recording-paste");
  await attach(page, recording("standup.wav"));
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(
    (text) => navigator.clipboard.writeText(text),
    "A line of a long paste.\n".repeat(400),
  );
  await field(page).focus();
  await page.keyboard.press("ControlOrMeta+v");
  await expect(card(page, "standup.wav")).toContainText("Audio ·", TRANSCRIBED);
  await expect(card(page, "Pasted text.txt")).toContainText("Text ·");

  await page.reload({ waitUntil: "networkidle" });
  await expect(card(page, "standup.wav")).toContainText("Audio ·");
  await expect(card(page, "Pasted text.txt")).toContainText("Text ·");
  await expect(page.locator("[data-attachment]")).toHaveCount(2);
  await field(page).fill("Compare these");
  await send(page).click();
  await expect(page).toHaveURL(/\/chat\//);
  await expect(
    page.locator('[data-role="assistant"]').filter({ visible: true }).last(),
  ).toContainText("2 attachments");
  // Neither comes back into the next message.
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("[data-attachment]")).toHaveCount(0);
});

test("a failed recording says why, and costs nothing", async ({
  page,
  baseURL,
}) => {
  const session = await open(page, baseURL, "recording-fail");
  await attach(
    page,
    recording("a.wav", "mock:unavailable"),
    recording("b.wav", "mock:unreadable"),
    recording("c.wav", "mock:silent"),
    { ...recording("d.mp3"), buffer: Buffer.from("only words, no song") },
  );
  await expect(card(page, "a.wav")).toContainText(
    "couldn't be transcribed",
    TRANSCRIBED,
  );
  await expect(card(page, "b.wav")).toContainText(
    "No sound could be read",
    TRANSCRIBED,
  );
  await expect(card(page, "c.wav")).toContainText(
    "No speech found",
    TRANSCRIBED,
  );
  await expect(card(page, "d.mp3")).toContainText("not what its name says");
  // Only the one that may work another time offers to try again.
  await expect(page.getByRole("button", { name: "Retry b.wav" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Retry a.wav" }).click();
  await expect(card(page, "a.wav")).toContainText("Transcribing…");
  await expect(card(page, "a.wav")).toContainText(
    "couldn't be transcribed",
    TRANSCRIBED,
  );
  await expect
    .poll(() => charges(session.userId))
    .toEqual({ calls: 1, open: 0 });
});

test("removing a recording while it is transcribed leaves its charge, not the file", async ({
  page,
  baseURL,
}) => {
  const session = await open(page, baseURL, "recording-cancel");
  await attach(page, recording("a.wav", "mock:slow"));
  await expect
    .poll(async () => {
      const { rows } = await db.query(
        "select 1 from transcription where user_id = $1 and status = 'transcribing'",
        [session.userId],
      );
      return rows.length;
    })
    .toBe(1);
  await page.getByRole("button", { name: "Cancel a.wav" }).click();
  await expect(card(page, "a.wav")).toHaveCount(0);
  await expect
    .poll(async () => {
      const { rows } = await db.query(
        "select 1 from attachment where user_id = $1",
        [session.userId],
      );
      return rows.length;
    })
    .toBe(0);
  await expect
    .poll(() => charges(session.userId), { timeout: 45_000 })
    .toEqual({ calls: 1, open: 0 });
});

test("without credits a recording is refused before it is sent", async ({
  page,
  baseURL,
}) => {
  const session = await open(page, baseURL, "recording-broke");
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros, note) select $1, 'admin', -sum(amount_micros), 'test' from credit_grant where user_id = $1",
    [session.userId],
  );
  await attach(page, recording("a.wav"));
  await expect(card(page, "a.wav")).toContainText("used all your credits");
  const { rows } = await db.query(
    "select 1 from attachment where user_id = $1",
    [session.userId],
  );
  expect(rows).toHaveLength(0);
});
