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
 * Scenario 2: the first switch to a chat after a reload: its content was
 * stored on the device (IndexedDB) by an earlier visit, not yet read in
 * this page.
 */

const target = (chat: SeededChat) => ({
  ids: chat.messageIds,
  endMarker: chat.endMarker,
});

const REPS: Record<string, [number, number]> = {
  t30: [6, 4],
  t200: [6, 4],
};

test("chat switch after reload (from IndexedDB)", async ({ browser }) => {
  const seed = readSeed();
  const chats = seed.main.chats;
  const pivot = chats.pivot as SeededChat;
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("switch-after-reload");
  await page.goto(`/chat/${pivot.id}`);
  await waitForChat(page, target(pivot));
  // Store both chats on the device.
  for (const key of Object.keys(REPS)) {
    const chat = chats[key] as SeededChat;
    await chatLink(page, chat.title).click();
    await waitForChat(page, target(chat));
    await idle(page, 1000);
  }

  for (const cpu of cpuRates()) {
    for (const [key, [full1, full4]] of Object.entries(REPS)) {
      const chat = chats[key] as SeededChat;
      const count = reps(cpu === 1 ? full1 : full4);
      for (let round = 0; round < count; round++) {
        await cdp.cpu(1);
        await page.goto(`/chat/${pivot.id}`);
        await waitForChat(page, target(pivot));
        // The replica's start-up pull and writes are done.
        await idle(page, 1500);
        await cdp.cpu(cpu);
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
          "script (CDP)": { unit: "ms", value: busy.script },
        });
      }
    }
  }
  await cdp.cpu(1);
  recorder.save();
  await context.close();
});
