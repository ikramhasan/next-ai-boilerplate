import { test } from "@playwright/test";
import {
  Cdp,
  chatLink,
  delta,
  idle,
  longTasksSince,
  signedInContext,
  timeClick,
  waitForChat,
} from "../lib/browser.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";

/*
 * Scenario 1: switching to a chat already opened in this session (its
 * content in memory), from a small chat, for threads of 4, 30, 200 and
 * 1000 messages.
 */

const target = (chat: SeededChat) => ({
  ids: chat.messageIds,
  endMarker: chat.endMarker,
});

/** Repetitions per size at 1x and at 4x (fewer for the slow ones). */
const REPS: Record<string, [number, number]> = {
  t4: [10, 6],
  t30: [10, 6],
  t200: [8, 5],
  t1000: [5, 3],
};

test("chat switch (in memory)", async ({ browser }) => {
  const seed = readSeed();
  const chats = seed.main.chats;
  const pivot = chats.pivot as SeededChat;
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("switch");
  await page.goto(`/chat/${pivot.id}`);
  await waitForChat(page, target(pivot));

  const goPivot = async () => {
    await chatLink(page, pivot.title).click();
    await waitForChat(page, target(pivot));
    await idle(page, 250);
  };
  // Open every chat once: from here on it is in memory.
  for (const key of Object.keys(REPS)) {
    const chat = chats[key] as SeededChat;
    await chatLink(page, chat.title).click();
    await waitForChat(page, target(chat));
    await goPivot();
  }

  for (const cpu of cpuRates()) {
    await cdp.cpu(cpu);
    for (const [key, [full1, full4]] of Object.entries(REPS)) {
      const chat = chats[key] as SeededChat;
      const count = reps(cpu === 1 ? full1 : full4);
      // One unmeasured switch: warm JIT and caches for this size.
      await chatLink(page, chat.title).click();
      await waitForChat(page, target(chat));
      for (let round = 0; round < count; round++) {
        await goPivot();
        const before = await cdp.metrics();
        const timing = await timeClick(
          chatLink(page, chat.title),
          target(chat),
        );
        const after = await cdp.metrics();
        const tasks = await longTasksSince(
          page,
          timing.start,
          timing.start + timing.settled,
        );
        const busy = delta(before, after);
        recorder.addAll(key, cpu, {
          complete: { unit: "ms", value: timing.complete },
          "first paint": { unit: "ms", value: timing.firstPaint },
          settled: { unit: "ms", value: timing.settled },
          "long tasks": { unit: "ms", value: tasks.total },
          "longest task": { unit: "ms", value: tasks.longest },
          "blocking time": { unit: "ms", value: tasks.blocking },
          "script (CDP)": { unit: "ms", value: busy.script },
          "layout (CDP)": { unit: "ms", value: busy.layout },
          "style (CDP)": { unit: "ms", value: busy.style },
        });
        if (timing.unsettled) {
          recorder.add(`${key} never settled`, cpu, "count", [1]);
        }
      }
    }
  }
  await cdp.cpu(1);
  recorder.save();
  await context.close();
});
