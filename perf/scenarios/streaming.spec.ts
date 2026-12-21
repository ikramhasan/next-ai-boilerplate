import { type Page, test } from "@playwright/test";
import { database } from "../../e2e/chat-helpers.mts";
import {
  Cdp,
  delta,
  frameStats,
  idle,
  longTasksSince,
  signedInContext,
  startFrames,
  stopFrames,
} from "../lib/browser.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";
import {
  allowTurns,
  followAnswer,
  scrollBehaviour,
  send,
} from "../lib/turns.mts";

/*
 * Scenario 4: an answer streaming in, in the 200-message thread and in a
 * new chat: frame intervals from a rAF loop, long tasks and script time
 * from the send to the end of the answer, and how the view moved.
 */

/** Each trigger and its repetitions. */
const TRIGGERS = [
  ["mock:long", 3],
  ["mock:markdown", 2],
] as const;

/** Open the thread (or a new chat) and let it settle, at 1x. */
async function open(page: Page, cdp: Cdp, chatId: string | null) {
  await cdp.cpu(1);
  if (chatId) {
    await page.goto(`/chat/${chatId}`);
    await page.locator('[data-slot="message-scroller-viewport"]').waitFor();
  } else {
    await page.goto("/");
    await page.getByRole("textbox", { name: "Message" }).waitFor();
  }
  await idle(page, 800);
}

/** Send `text` and measure until its answer has finished streaming. */
async function measureTurn(page: Page, cdp: Cdp, text: string) {
  await startFrames(page);
  const before = await cdp.metrics();
  const sentAt = await send(page, text);
  const answer = await followAnswer(page);
  const after = await cdp.metrics();
  const frames = await stopFrames(page);
  const tasks = await longTasksSince(page, sentAt, answer.done);
  // Frames while text streamed in, not the wait before it.
  let at = frames.start;
  const streaming = frames.intervals.filter((interval) => {
    at += interval;
    return at >= answer.firstText;
  });
  const stats = frameStats(streaming);
  const view = scrollBehaviour(frames.scroll);
  return {
    streaming,
    frames: stats.frames,
    values: {
      "frame median": { unit: "ms", value: stats.median },
      "frame p95": { unit: "ms", value: stats.p95 },
      "frame p99": { unit: "ms", value: stats.p99 },
      "frame max": { unit: "ms", value: stats.max },
      "frames over 50ms": { unit: "count", value: stats.over50 },
      "long tasks": { unit: "ms", value: tasks.total },
      "script (CDP)": { unit: "ms", value: delta(before, after).script },
      "stream duration": { unit: "ms", value: answer.done - answer.firstText },
      "view jumps up": { unit: "count", value: view.upJumps },
      "largest scroll move": { unit: "px", value: view.largestMove },
      "end from bottom": { unit: "px", value: view.endFromBottom },
    } satisfies Parameters<Recorder["addAll"]>[2],
  };
}

test("streaming", async ({ browser }) => {
  const seed = readSeed();
  const db = await database();
  const chat = seed.main.chats.stream200 as SeededChat;
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("streaming");

  for (const cpu of cpuRates()) {
    for (const where of ["t200", "new chat"] as const) {
      for (const [trigger, count] of TRIGGERS) {
        for (let round = 0; round < reps(count, 1); round++) {
          await open(page, cdp, where === "t200" ? chat.id : null);
          await allowTurns(db, seed.main.userId);
          await cdp.cpu(cpu);
          const turn = await measureTurn(page, cdp, `Explain it ${trigger}`);
          const prefix = `${where} ${trigger}`;
          recorder.addAll(prefix, cpu, turn.values);
          recorder.add(`${prefix} frames`, cpu, "count", [turn.frames], {
            raw: turn.streaming.map((value) => Math.round(value * 10) / 10),
          });
        }
      }
    }
  }
  await cdp.cpu(1);
  recorder.save();
  await context.close();
  await db.end();
});
