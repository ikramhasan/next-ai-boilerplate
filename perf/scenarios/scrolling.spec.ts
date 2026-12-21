import type { Page } from "@playwright/test";
import { test } from "@playwright/test";
import {
  Cdp,
  delta,
  frameStats,
  idle,
  longTasksSince,
  signedInContext,
  startFrames,
  stopFrames,
  waitForChat,
} from "../lib/browser.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";

/*
 * Scenario 5: scrolling a long thread with real wheel input, from the
 * bottom up and back down: frame intervals, long tasks, layout shifts,
 * and items painted late (an item still skipped by `content-visibility`
 * while already inside the viewport).
 *
 * Wheel steps of 120 px with a 16 ms pause (each step is also a CDP
 * round trip: about 2,400 px/s in practice, a steady scroll), 10,000 px
 * up and back down: both threads are longer than that, so they scroll the
 * same distance through the same kind of content. Each round starts from
 * a fresh load (no item painted yet).
 */

const STEP_PX = 120;
const MAX_DISTANCE = 10_000;

async function scrollViewport(page: Page, direction: -1 | 1) {
  const startedAt = Date.now();
  let moved = 0;
  const position = () =>
    page.evaluate(() => {
      const viewport = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="message-scroller-viewport"]',
        ),
      ].find((element) => element.checkVisibility());
      return viewport
        ? {
            top: viewport.scrollTop,
            max: viewport.scrollHeight - viewport.clientHeight,
          }
        : { top: 0, max: 0 };
    });
  const start = await position();
  while (moved < MAX_DISTANCE) {
    await page.mouse.wheel(0, direction * STEP_PX);
    await page.waitForTimeout(16);
    moved += STEP_PX;
    if (moved % (STEP_PX * 25) === 0) {
      const now = await position();
      if (
        (direction < 0 && now.top <= 0) ||
        (direction > 0 && now.top >= now.max - 1)
      ) {
        break;
      }
    }
  }
  // Let the last wheel's smooth scroll finish.
  await page.waitForTimeout(300);
  const end = await position();
  return {
    distance: Math.abs(end.top - start.top),
    ms: Date.now() - startedAt,
  };
}

const REPS: Record<string, [number, number]> = {
  t200: [2, 2],
  t1000: [2, 2],
};

test("scrolling long threads", async ({ browser }) => {
  const seed = readSeed();
  const context = await signedInContext(browser, seed.main);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const recorder = new Recorder("scrolling");

  for (const [key, [full1, full4]] of Object.entries(REPS)) {
    const chat = seed.main.chats[key] as SeededChat;
    const target = { ids: chat.messageIds, endMarker: chat.endMarker };
    for (const cpu of cpuRates()) {
      for (let round = 0; round < reps(cpu === 1 ? full1 : full4, 1); round++) {
        await cdp.cpu(1);
        await page.goto(`/chat/${chat.id}`);
        await waitForChat(page, target);
        await idle(page, 1000);
        const box = await page
          .locator('[data-slot="message-scroller-viewport"]')
          .boundingBox();
        await page.mouse.move(
          (box?.x ?? 0) + (box?.width ?? 0) / 2,
          (box?.y ?? 0) + (box?.height ?? 0) / 2,
        );
        await cdp.cpu(cpu);
        await page.evaluate(() => {
          const perf = (
            window as unknown as {
              __perf: { watchCv: boolean; cv: unknown[] };
            }
          ).__perf;
          perf.cv.length = 0;
          perf.watchCv = true;
        });
        const startAt = await page.evaluate(() => performance.now());
        await startFrames(page);
        const before = await cdp.metrics();
        const up = await scrollViewport(page, -1);
        const down = await scrollViewport(page, 1);
        const after = await cdp.metrics();
        const frames = await stopFrames(page);
        const endAt = await page.evaluate(() => performance.now());
        const tasks = await longTasksSince(page, startAt, endAt);
        const visual = await page.evaluate((from) => {
          const perf = (
            window as unknown as {
              __perf: {
                watchCv: boolean;
                cv: [number, boolean, boolean][];
                shifts: [number, number][];
              };
            }
          ).__perf;
          perf.watchCv = false;
          const shifts = perf.shifts.filter(([at]) => at >= from);
          return {
            lateItems: perf.cv.filter(
              ([, skipped, inView]) => !skipped && inView,
            ).length,
            shiftCount: shifts.length,
            shiftScore: shifts.reduce((sum, [, value]) => sum + value, 0),
          };
        }, startAt);
        const stats = frameStats(frames.intervals);
        const busy = delta(before, after);
        recorder.addAll(key, cpu, {
          "frame median": { unit: "ms", value: stats.median },
          "frame p95": { unit: "ms", value: stats.p95 },
          "frame p99": { unit: "ms", value: stats.p99 },
          "frame max": { unit: "ms", value: stats.max },
          "frames over 50ms": { unit: "count", value: stats.over50 },
          "long tasks": { unit: "ms", value: tasks.total },
          "script (CDP)": { unit: "ms", value: busy.script },
          "layout+style (CDP)": { unit: "ms", value: busy.layout + busy.style },
          "items painted late": { unit: "count", value: visual.lateItems },
          "layout shifts": { unit: "count", value: visual.shiftCount },
          "layout shift score": { unit: "ratio", value: visual.shiftScore },
          "distance scrolled": {
            unit: "px",
            value: up.distance + down.distance,
          },
          "scroll speed": {
            unit: "px",
            value: ((up.distance + down.distance) / (up.ms + down.ms)) * 1000,
          },
        });
      }
    }
  }
  await cdp.cpu(1);
  recorder.save();
  await context.close();
});
