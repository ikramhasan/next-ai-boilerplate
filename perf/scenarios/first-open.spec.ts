import type { Page } from "@playwright/test";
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
 * Scenario 1b: opening a chat whose content is in memory but whose screen
 * is not kept (the chat area keeps the last few mounted, `kept-screens.ts`):
 * a full mount of the conversation from the replica, the cost every chat
 * pays the first time it is opened in a tab. `switch` measures coming back
 * to a kept screen. Before each round, six other chats are opened so the
 * target's screen is dropped (checked: none of its messages is left in the
 * document), then the pivot; the switch starts from the pivot.
 */

const target = (chat: SeededChat) => ({
  ids: chat.messageIds,
  endMarker: chat.endMarker,
});

const REPS: Record<string, [number, number]> = {
  t30: [4, 3],
  t200: [4, 3],
  t1000: [4, 3],
};

const OTHERS = ["walk0", "walk1", "walk2", "walk3", "walk4", "walk5"];

test("chat first open (in memory, not kept)", async ({ browser }) => {
  const seed = readSeed();
  const chats = seed.main.chats;
  const pivot = chats.pivot as SeededChat;
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("first-open");
  await page.goto(`/chat/${pivot.id}`);
  await waitForChat(page, target(pivot));

  const open = async (key: string) => {
    const chat = chats[key] as SeededChat;
    await chatLink(page, chat.title).click();
    await waitForChat(page, target(chat));
    await idle(page, 250);
  };
  /** Opens enough other chats that `chat`'s screen is dropped. */
  const forget = async (chat: SeededChat) => {
    for (const key of OTHERS) {
      await open(key);
    }
    await open("pivot");
    const left = await page.evaluate(
      (id) => document.querySelector(`[data-message-id="${id}"]`) !== null,
      chat.messageIds.at(-1) ?? "",
    );
    if (left) {
      throw new Error(`${chat.title}: its screen is still mounted`);
    }
  };
  // Every chat once: from here on its content is in memory.
  for (const key of [...Object.keys(REPS), ...OTHERS]) {
    await open(key);
  }

  for (const cpu of cpuRates()) {
    for (const [key, [full1, full4]] of Object.entries(REPS)) {
      const chat = chats[key] as SeededChat;
      for (let round = 0; round < reps(cpu === 1 ? full1 : full4, 1); round++) {
        await cdp.cpu(1);
        await forget(chat);
        await cdp.cpu(cpu);
        await measure(page, cdp, recorder, key, cpu, chat);
      }
    }
  }
  await cdp.cpu(1);
  recorder.save();
  await context.close();
});

async function measure(
  page: Page,
  cdp: Cdp,
  recorder: Recorder,
  key: string,
  cpu: number,
  chat: SeededChat,
) {
  const before = await cdp.metrics();
  const timing = await timeClick(chatLink(page, chat.title), target(chat));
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
    "script (CDP)": { unit: "ms", value: busy.script },
    "layout (CDP)": { unit: "ms", value: busy.layout },
    "style (CDP)": { unit: "ms", value: busy.style },
  });
}
