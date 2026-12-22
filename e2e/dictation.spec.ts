import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies, letTimePass } from "./admin-helpers.mts";
import { database, signIn } from "./chat-helpers.mts";

/*
 * Live dictation in the composer (production build, `AI_MOCK=true`: the
 * server opens mock sessions and the browser plays the scripted transcript).
 * Chromium's fake microphone (`--use-fake-device-for-media-stream`, see
 * playwright.config.ts) feeds the real capture path: getUserMedia, the PCM
 * AudioWorklet and the resampler. The mock is clocked by that audio, so
 * words only appear if the pipeline really runs.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

const field = (page: Page) => page.getByRole("textbox", { name: "Message" });
const mirror = (page: Page) =>
  page.locator('[data-slot="prompt-input-textarea-mirror"]');
const interim = (page: Page) => page.locator('[data-slot="dictation-interim"]');
const dictate = (page: Page) => page.getByRole("button", { name: "Dictate" });
const stop = (page: Page) =>
  page.getByRole("button", { name: "Stop dictation" });
const meter = (page: Page) =>
  page.locator('[data-slot="credit-meter"]').filter({ visible: true });

async function open(page: Page, baseURL: string | undefined, label: string) {
  const session = await signIn(db, baseURL ?? "", label);
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page.goto("/", { waitUntil: "networkidle" });
  return { session, problems };
}

/** Sessions the server still has open (never ended) for this user. */
async function openSessions(userId: string): Promise<number> {
  const { rows } = await db.query<{ count: string }>(
    "select count(*) from model_call where user_id = $1 and purpose = 'dictation' and status = 'started'",
    [userId],
  );
  return Number(rows[0]?.count ?? 0);
}

test("words arrive live, settle at the caret, and Stop ends the session", async ({
  page,
  baseURL,
}) => {
  const { session, problems } = await open(page, baseURL, "dictation-live");
  await field(page).fill("Dear team, Thanks");
  // The caret after "Dear team,".
  await field(page).evaluate((element: HTMLTextAreaElement) =>
    element.setSelectionRange(10, 10),
  );
  await dictate(page).click();
  await expect(stop(page)).toBeVisible();

  // Provisional words show in the mirror, lighter, and never in the value
  // (the saved draft).
  await expect(interim(page)).not.toHaveText("", { timeout: 20_000 });
  const split = await page.evaluate(() => {
    const textarea = document.querySelector("textarea");
    const live = document.querySelector('[data-slot="dictation-interim"]');
    return { value: textarea?.value ?? "", interim: live?.textContent ?? "" };
  });
  if (split.interim.trim()) {
    expect(split.value).not.toContain(split.interim.trim());
  }
  await expect(mirror(page)).toContainText("Can you draft a short note", {
    timeout: 20_000,
  });
  // A language switch mid-message.
  await expect(mirror(page)).toContainText("tradúcelo", { timeout: 20_000 });
  await expect(field(page)).toHaveAttribute("readonly", "");

  await stop(page).click();
  await expect(dictate(page)).toBeVisible();
  await expect(mirror(page)).toHaveCount(0);
  const value = await field(page).inputValue();
  expect(value).toMatch(/^Dear team, Can you draft a short note to the team/);
  expect(value.endsWith(" Thanks")).toBe(true);
  // Editable again, focused, the caret just after the dictated words.
  await expect(field(page)).not.toHaveAttribute("readonly", "");
  await expect(field(page)).toBeFocused();
  const caret = await field(page).evaluate(
    (element: HTMLTextAreaElement) => element.selectionStart,
  );
  expect(caret).toBe(value.length - " Thanks".length);

  await expect.poll(() => openSessions(session.userId)).toBe(0);
  expect(problems).toEqual([]);
});

test("Escape puts the message and selection back", async ({
  page,
  baseURL,
}) => {
  const { session, problems } = await open(page, baseURL, "dictation-cancel");
  await field(page).fill("Keep this text");
  await field(page).evaluate((element: HTMLTextAreaElement) =>
    element.setSelectionRange(5, 9),
  );
  await dictate(page).click();
  await expect(mirror(page)).toContainText("Can you draft", {
    timeout: 20_000,
  });
  await expect(field(page)).not.toHaveValue("Keep this text", {
    timeout: 20_000,
  });
  await page.keyboard.press("Escape");
  await expect(dictate(page)).toBeVisible();
  await expect(field(page)).toHaveValue("Keep this text");
  const selection = await field(page).evaluate(
    (element: HTMLTextAreaElement) => [
      element.selectionStart,
      element.selectionEnd,
    ],
  );
  expect(selection).toEqual([5, 9]);
  await expect.poll(() => openSessions(session.userId)).toBe(0);
  expect(problems).toEqual([]);
});

test("Enter while dictating finishes it and sends what was said", async ({
  page,
  baseURL,
}) => {
  const { problems } = await open(page, baseURL, "dictation-send");
  await field(page).click();
  // The shortcut starts it from the message field. A press before the
  // page has hydrated finds no listener yet: press again until it takes,
  // but never while one is already opening the microphone.
  await expect(async () => {
    const opening =
      (await dictate(page).getAttribute("aria-pressed")) === "true";
    if (!(opening || (await stop(page).isVisible()))) {
      await page.keyboard.press("ControlOrMeta+Shift+Space");
    }
    await expect(stop(page)).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(field(page)).toBeFocused();
  await expect(mirror(page)).toContainText("Can you draft a short", {
    timeout: 20_000,
  });
  await page.keyboard.press("Enter");
  const sent = page.locator('[data-role="user"]').filter({ visible: true });
  await expect(sent).toHaveCount(1, { timeout: 20_000 });
  await expect(sent).toContainText("Can you draft a short");
  await expect(field(page)).toHaveValue("");
  await expect(dictate(page)).toBeVisible();
  expect(problems).toEqual([]);
});

test("a dictation is charged in credits and the meter moves", async ({
  page,
  baseURL,
}) => {
  const { problems } = await open(page, baseURL, "dictation-credits");
  await expect(meter(page)).toContainText(/ of [\d,]+ credits used/);
  const before = await meter(page).textContent();
  await dictate(page).click();
  await expect(mirror(page)).toContainText("Can you draft", {
    timeout: 20_000,
  });
  await letTimePass(page, 1500);
  await stop(page).click();
  await expect(dictate(page)).toBeVisible();
  await expect(meter(page)).not.toHaveText(before ?? "", { timeout: 15_000 });
  // Credits only: no dollars anywhere.
  await expect(page.getByText(/\$\d/)).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("without credits, dictation is refused the way the chat is", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "dictation-out");
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros) values ($1, 'signup', 0)",
    [session.userId],
  );
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page.goto("/", { waitUntil: "networkidle" });
  await field(page).fill("Already typed");
  await dictate(page).click();
  await expect(page.getByText("You're out of credits")).toBeVisible({
    timeout: 20_000,
  });
  await expect(dictate(page)).toBeVisible();
  await expect(field(page)).toHaveValue("Already typed");
  await expect(field(page)).not.toHaveAttribute("readonly", "");
  // The refused request is the only console line (the browser's note of
  // the 402 status).
  expect(problems.filter((text) => !text.includes("402"))).toEqual([]);
});

test("in Bengali, the microphone and a refusal speak Bengali", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "dictation-bn");
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros) values ($1, 'signup', 0)",
    [session.userId],
  );
  // The account's language wins over the browser's on a signed-in page.
  await db.query(`update "user" set locale = 'bn' where id = $1`, [
    session.userId,
  ]);
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  await page
    .context()
    .addCookies([{ name: "app_locale", value: "bn", url: session.baseURL }]);
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.locator("html")).toHaveAttribute("lang", "bn");
  await page.getByRole("button", { name: "বলে লিখুন" }).click();
  // The server sent a code and the name of a sentence, never English words.
  const alert = page.locator('[data-slot="dictation-alert"]');
  await expect(alert).toContainText("আপনার ক্রেডিট শেষ", { timeout: 20_000 });
  await expect(alert).toContainText(
    "আপনার প্ল্যানের সব ক্রেডিট ব্যবহার হয়ে গেছে, তাই বলে লেখা শুরু করা যাবে না।",
  );
  await expect(alert).not.toContainText(/[A-Za-z]{4,}/);
  await alert.getByRole("button", { name: "বন্ধ করুন" }).click();
  await expect(alert).toHaveCount(0);
  expect(problems.filter((text) => !text.includes("402"))).toEqual([]);
});

/** A chat of one question and answer, for the sidebar. */
async function seedChat(userId: string, title: string) {
  const chatId = crypto.randomUUID();
  const question = crypto.randomUUID();
  const answer = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  await db.query(
    `insert into message (id, chat_id, parent_id, role, parts, status)
     values ($1, $3, null, 'user', $4, 'completed'),
            ($2, $3, $1, 'assistant', $5, 'completed')`,
    [
      question,
      answer,
      chatId,
      JSON.stringify([{ type: "text", text: `A question in ${title}` }]),
      JSON.stringify([{ type: "text", text: `An answer in ${title}` }]),
    ],
  );
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    answer,
    chatId,
  ]);
  return chatId;
}

test("leaving a chat mid-dictation ends it, and the chat comes back ready", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "dictation-leave");
  const problems = watchConsole(page);
  await addCookies(page.context(), session);
  const first = await seedChat(session.userId, "Spoken here");
  await seedChat(session.userId, "Somewhere else");
  await page.goto(`/chat/${first}`, { waitUntil: "networkidle" });
  const visible = (locator: ReturnType<typeof field>) =>
    locator.filter({ visible: true });
  await visible(dictate(page)).click();
  await expect(visible(stop(page))).toBeVisible();
  await expect(visible(mirror(page))).toContainText("Can you draft", {
    timeout: 20_000,
  });

  // The chat's screen is kept, hidden, while another one shows.
  const sidebar = page.getByRole("navigation", { name: "Conversations" });
  await sidebar.getByRole("link", { name: "Somewhere else" }).click();
  await expect(page.getByText("An answer in Somewhere else")).toBeVisible();
  await expect.poll(() => openSessions(session.userId)).toBe(0);

  // Back: the microphone is off and the field is the field again (words
  // already settled stay in it, as when the page is left).
  await sidebar.getByRole("link", { name: "Spoken here" }).click();
  // Until this chat shows, everything below would hold for the other one's
  // screen too, and the text would go into its field.
  await expect(page.getByText("An answer in Spoken here")).toBeVisible();
  await expect(page.getByText("An answer in Somewhere else")).toBeHidden();
  await expect(visible(dictate(page))).toBeVisible();
  await expect(visible(stop(page))).toHaveCount(0);
  await expect(visible(mirror(page))).toHaveCount(0);
  await expect(visible(field(page))).not.toHaveAttribute("readonly", "");
  await visible(field(page)).fill("Typed after");
  await expect(visible(field(page))).toHaveValue("Typed after");
  expect(problems).toEqual([]);
});
