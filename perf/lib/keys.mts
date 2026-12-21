import type { Page } from "@playwright/test";

/*
 * Per-keystroke latency while typing in the composer, two ways:
 *
 * - The Event Timing API: an interaction's duration, from the key event to
 *   the next paint, with its processing time. Chrome reports only entries of
 *   16 ms or more, so a fast keystroke has none (counted as "under 16").
 * - Our own estimate for every keystroke: from the keydown's timestamp to a
 *   task queued in the next animation frame, which runs after that frame
 *   has been produced (an upper bound of the next paint).
 */

export async function watchKeys(page: Page) {
  await page.evaluate(() => {
    const store = window as unknown as {
      __keys?: { latencies: number[]; listener: (event: Event) => void };
    };
    if (store.__keys) {
      document.removeEventListener("keydown", store.__keys.listener, true);
    }
    const latencies: number[] = [];
    const listener = (event: Event) => {
      const at = event.timeStamp;
      requestAnimationFrame(() => {
        setTimeout(() => latencies.push(performance.now() - at), 0);
      });
    };
    document.addEventListener("keydown", listener, true);
    store.__keys = { latencies, listener };
  });
}

export interface KeyReport {
  /** Our estimate, every keystroke. */
  nextFrame: number[];
  /** Event Timing: the longest entry per interaction (≥ 16 ms only). */
  interactions: number[];
  /** Event Timing: processing time of the same entries. */
  processing: number[];
  keystrokes: number;
}

export async function readKeys(page: Page, since: number): Promise<KeyReport> {
  // The last frame's task has to run first.
  await page.waitForTimeout(100);
  return page.evaluate((from) => {
    const store = window as unknown as {
      __keys: { latencies: number[]; listener: (event: Event) => void };
      __perf: {
        events: {
          name: string;
          start: number;
          duration: number;
          processing: number;
          id: number;
        }[];
      };
    };
    document.removeEventListener("keydown", store.__keys.listener, true);
    const byInteraction = new Map<
      number,
      { duration: number; processing: number }
    >();
    for (const entry of store.__perf.events) {
      if (entry.start < from || entry.id === 0) {
        continue;
      }
      if (
        !["keydown", "keypress", "keyup", "beforeinput", "input"].includes(
          entry.name,
        )
      ) {
        continue;
      }
      const seen = byInteraction.get(entry.id);
      if (!seen || entry.duration > seen.duration) {
        byInteraction.set(entry.id, {
          duration: entry.duration,
          processing: entry.processing,
        });
      }
    }
    return {
      nextFrame: store.__keys.latencies,
      interactions: [...byInteraction.values()].map((item) => item.duration),
      processing: [...byInteraction.values()].map((item) => item.processing),
      keystrokes: store.__keys.latencies.length,
    };
  }, since);
}

/** 80 characters of ordinary text. */
export const TYPED_TEXT =
  "How would you split this into smaller steps and test each of them alone?".padEnd(
    80,
    " ok",
  );
