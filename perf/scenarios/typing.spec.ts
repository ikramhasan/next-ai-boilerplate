import { type Page, test } from "@playwright/test";
import { database } from "../../e2e/chat-helpers.mts";
import {
  Cdp,
  composer,
  delta,
  frameStats,
  idle,
  longTasksSince,
  type RendererMetrics,
  signedInContext,
  startFrames,
  stopFrames,
  waitForChat,
} from "../lib/browser.mts";
import { readKeys, TYPED_TEXT, watchKeys } from "../lib/keys.mts";
import { cpuRates, quantile, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";
import { allowTurns, followAnswer, send } from "../lib/turns.mts";

/*
 * Scenario 6: typing 80 characters in the composer at a human pace (real
 * key events, 80 ms apart) with the 200- and 1000-message threads open,
 * and while an answer streams into the 200-message thread.
 */

const KEY_DELAY_MS = 80;

const median = (values: number[]) =>
  quantile(
    [...values].sort((a, b) => a - b),
    0.5,
  );
const p95 = (values: number[]) =>
  quantile(
    [...values].sort((a, b) => a - b),
    0.95,
  );
const max = (values: number[]) => Math.max(0, ...values);

interface Harness {
  page: Page;
  cdp: Cdp;
  recorder: Recorder;
}

/** Read the keystrokes, frames and busy time since `since` into rows. */
async function recordKeys(
  { page, cdp, recorder }: Harness,
  prefix: string,
  cpu: number,
  window: { since: number; until: number; before: RendererMetrics },
) {
  const after = await cdp.metrics();
  const frames = await stopFrames(page);
  const keys = await readKeys(page, window.since);
  const tasks = await longTasksSince(page, window.since, window.until);
  const stats = frameStats(frames.intervals);
  recorder.addAll(prefix, cpu, {
    "key→frame median": { unit: "ms", value: median(keys.nextFrame) },
    "key→frame p95": { unit: "ms", value: p95(keys.nextFrame) },
    "key→frame max": { unit: "ms", value: max(keys.nextFrame) },
    "keys with event ≥16ms": {
      unit: "ratio",
      value: keys.interactions.length / Math.max(1, keys.keystrokes),
    },
    "event duration p95 (≥16ms only)": {
      unit: "ms",
      value: keys.interactions.length > 0 ? p95(keys.interactions) : 0,
    },
    "event duration max": { unit: "ms", value: max(keys.interactions) },
    "event processing max": { unit: "ms", value: max(keys.processing) },
    "frame p95": { unit: "ms", value: stats.p95 },
    "frames over 50ms": { unit: "count", value: stats.over50 },
    "long tasks": { unit: "ms", value: tasks.total },
    "script (CDP)": { unit: "ms", value: delta(window.before, after).script },
  });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
}

/** Typing with an idle thread open. */
async function typeInThread(
  harness: Harness,
  chat: SeededChat,
  key: string,
  rates: number[],
) {
  const { page, cdp } = harness;
  await page.goto(`/chat/${chat.id}`);
  await waitForChat(page, { ids: chat.messageIds, endMarker: chat.endMarker });
  await idle(page, 1000);
  for (const cpu of rates.filter((rate) => cpuRates().includes(rate))) {
    await cdp.cpu(cpu);
    for (let round = 0; round < reps(2, 1); round++) {
      await composer(page).click();
      await idle(page, 300);
      await watchKeys(page);
      await startFrames(page);
      const before = await cdp.metrics();
      const since = await page.evaluate(() => performance.now());
      await page.keyboard.type(TYPED_TEXT, { delay: KEY_DELAY_MS });
      const until = await page.evaluate(() => performance.now());
      await recordKeys(harness, key, cpu, { since, until, before });
    }
    await cdp.cpu(1);
  }
}

/**
 * Typing while an answer streams (mock:long, about three seconds): the
 * keys typed from its first text until it ends.
 */
async function typeWhileStreaming(
  harness: Harness,
  chat: SeededChat,
  allow: () => Promise<void>,
  cpu: number,
) {
  const { page, cdp } = harness;
  await cdp.cpu(1);
  await page.goto(`/chat/${chat.id}`);
  await page.locator('[data-slot="message-scroller-viewport"]').waitFor();
  await idle(page, 800);
  await allow();
  await cdp.cpu(cpu);
  await send(page, "Once more mock:long");
  let done = false;
  const answer = followAnswer(page).finally(() => {
    done = true;
  });
  await page.waitForFunction(
    () =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="message-scroller-viewport"]',
        ),
      ]
        .find((element) => element.checkVisibility())
        ?.getAttribute("aria-busy") === "true",
    undefined,
    { polling: "raf" },
  );
  await watchKeys(page);
  await startFrames(page);
  const before = await cdp.metrics();
  const since = await page.evaluate(() => performance.now());
  for (const character of TYPED_TEXT) {
    if (done) {
      break;
    }
    await page.keyboard.type(character);
    await page.waitForTimeout(KEY_DELAY_MS);
  }
  const until = await page.evaluate(() => performance.now());
  await answer;
  await recordKeys(harness, "t200 while streaming", cpu, {
    since,
    until,
    before,
  });
}

test("typing in the composer", async ({ browser }) => {
  const seed = readSeed();
  const db = await database();
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const harness: Harness = {
    page,
    cdp: await Cdp.attach(page),
    recorder: new Recorder("typing"),
  };
  await typeInThread(
    harness,
    seed.main.chats.t200 as SeededChat,
    "t200",
    cpuRates(),
  );
  // At 4x each keystroke in the 1000-message thread takes about a second:
  // 1x only.
  await typeInThread(
    harness,
    seed.main.chats.t1000 as SeededChat,
    "t1000",
    [1],
  );
  const stream = seed.main.chats.stream200 as SeededChat;
  const allow = () => allowTurns(db, seed.main.userId);
  for (const cpu of cpuRates()) {
    for (let round = 0; round < reps(2, 1); round++) {
      await typeWhileStreaming(harness, stream, allow, cpu);
    }
  }
  await harness.cdp.cpu(1);
  harness.recorder.save();
  await context.close();
  await db.end();
});
