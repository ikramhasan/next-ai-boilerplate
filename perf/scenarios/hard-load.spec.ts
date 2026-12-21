import { type Browser, test } from "@playwright/test";
import { Cdp, idle, signedInContext, waitForChat } from "../lib/browser.mts";
import {
  type LoadTiming,
  measureLoad,
  type NetworkTally,
  tallyNetwork,
  withLoadMarks,
} from "../lib/load.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type Seed, type SeededChat } from "../lib/seed.mts";

/*
 * Scenario 3: a hard load of /chat/<id>. Warm: a returning visit (the
 * same browser profile, its HTTP cache and IndexedDB filled by an earlier
 * visit), by reloading. Cold: a fresh browser context every time (nothing
 * cached, nothing stored). At 0 and 100 ms of added latency per request.
 * The local server speaks HTTP/1.1.
 *
 * To fit the run's time: the 1000-message thread only at 1x and 0 ms
 * (it takes 4-5 s at 1x, 15-20 s at 4x), and 4x only at 0 ms.
 */

const PLAN: {
  cpu: number;
  latency: number;
  sizes: string[];
  warm: number;
  cold: number;
}[] = [
  { cpu: 1, latency: 0, sizes: ["t30", "t200", "t1000"], warm: 5, cold: 3 },
  { cpu: 1, latency: 100, sizes: ["t30", "t200"], warm: 4, cold: 3 },
  { cpu: 4, latency: 0, sizes: ["t30", "t200"], warm: 3, cold: 2 },
];

const target = (chat: SeededChat) => ({
  ids: chat.messageIds,
  endMarker: chat.endMarker,
});

function record(
  recorder: Recorder,
  prefix: string,
  cpu: number,
  timing: LoadTiming,
  net: NetworkTally,
) {
  recorder.addAll(prefix, cpu, {
    "conversation visible": { unit: "ms", value: timing.conversation },
    "chat list visible": { unit: "ms", value: timing.list },
    interactive: { unit: "ms", value: timing.interactive },
    "blocking time": { unit: "ms", value: timing.blocking },
    "JS requests": { unit: "count", value: net.scripts },
    "JS transferred": { unit: "bytes", value: net.scriptEncoded },
    "JS decoded": { unit: "bytes", value: net.scriptDecoded },
  });
}

/** Reloads of one profile that visited every chat before. */
async function warm(
  browser: Browser,
  seed: Seed,
  recorder: Recorder,
  { cpu, latency, sizes, warm: times }: (typeof PLAN)[number],
) {
  const context = await signedInContext(browser, seed.main);
  await withLoadMarks(context);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  for (const key of sizes) {
    const chat = seed.main.chats[key] as SeededChat;
    await page.goto(`/chat/${chat.id}`);
    await waitForChat(page, target(chat));
    await idle(page, 1500);
  }
  await cdp.latency(latency);
  await cdp.cpu(cpu);
  for (const key of sizes) {
    const chat = seed.main.chats[key] as SeededChat;
    await page.goto(`/chat/${chat.id}`);
    await waitForChat(page, target(chat));
    await idle(page, 1000);
    const count = reps(times);
    for (let round = 0; round < count; round++) {
      const tally = await tallyNetwork(cdp);
      const timing = await measureLoad(page, `/chat/${chat.id}`, {
        reload: true,
      });
      record(recorder, `warm ${key} @${latency}ms`, cpu, timing, tally());
      await idle(page, 800);
    }
  }
  await context.close();
}

/** A new profile for every load. */
async function cold(
  browser: Browser,
  seed: Seed,
  recorder: Recorder,
  { cpu, latency, sizes, cold: times }: (typeof PLAN)[number],
) {
  for (const key of sizes) {
    const chat = seed.main.chats[key] as SeededChat;
    const count = reps(times);
    for (let round = 0; round < count; round++) {
      const context = await signedInContext(browser, seed.main);
      await withLoadMarks(context);
      const page = await context.newPage();
      const cdp = await Cdp.attach(page);
      await cdp.latency(latency);
      await cdp.cpu(cpu);
      const tally = await tallyNetwork(cdp);
      const timing = await measureLoad(page, `/chat/${chat.id}`);
      record(recorder, `cold ${key} @${latency}ms`, cpu, timing, tally());
      await context.close();
    }
  }
}

test("hard load, warm and cold", async ({ browser }) => {
  const seed = readSeed();
  const recorder = new Recorder("hard-load");
  for (const step of PLAN.filter((item) => cpuRates().includes(item.cpu))) {
    await warm(browser, seed, recorder, step);
    await cold(browser, seed, recorder, step);
  }
  recorder.save();
});
