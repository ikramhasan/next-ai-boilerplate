import type { Page } from "@playwright/test";
import type { Client } from "pg";
import { composer } from "./browser.mts";

/*
 * Sending a message from the composer and following its answer. The mock
 * model paces the stream itself (25 ms per chunk of three words): how long
 * an answer takes is the mock's, not the app's.
 */

/** Turns are rate limited per user (20 a minute): the harness's user only. */
export async function allowTurns(db: Client, userId: string) {
  await db.query("delete from rate_limit where key like $1", [
    `%chat:turn:${userId}`,
  ]);
}

/** Type the message (not measured) and send it with Enter; page time. */
export async function send(page: Page, text: string): Promise<number> {
  const field = composer(page);
  await field.click();
  await field.fill(text);
  const sentAt = await page.evaluate(() => performance.now());
  await field.press("Enter");
  return sentAt;
}

/** When the new answer's first text shows (page time), and when it ends. */
export async function followAnswer(
  page: Page,
  timeoutMs = 180_000,
): Promise<{ firstText: number; done: number }> {
  return page.evaluate(
    (limit) =>
      new Promise<{ firstText: number; done: number }>((resolve, reject) => {
        const begin = performance.now();
        // The chat on screen: chats left earlier may stay in the document,
        // hidden (kept screens).
        const viewport = () =>
          [
            ...document.querySelectorAll<HTMLElement>(
              '[data-slot="message-scroller-viewport"]',
            ),
          ].find((element) => element.checkVisibility());
        const answers = () =>
          viewport()?.querySelectorAll('[data-role="assistant"]') ?? [];
        const before = [...answers()].at(-1) ?? null;
        let firstText = -1;
        let started = false;
        /** The new answer's text has started to show. */
        const hasText = () => {
          const latest = [...answers()].at(-1) ?? null;
          const text =
            latest?.querySelector('[data-slot="markdown"]')?.textContent ?? "";
          return latest !== before && text.length > 0;
        };
        const tick = () => {
          if (performance.now() - begin > limit) {
            reject(new Error("the answer never finished"));
            return;
          }
          if (firstText < 0 && hasText()) {
            firstText = performance.now();
          }
          const busy = viewport()?.getAttribute("aria-busy") === "true";
          started ||= busy;
          if (started && !busy && firstText >= 0) {
            resolve({ firstText, done: performance.now() });
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    timeoutMs,
  );
}

/**
 * How the view moved while an answer streamed, from per-frame samples of
 * [scrollTop, scrollHeight, clientHeight, anchor top]: frames where the
 * view scrolled back up (a jump), the largest single-frame move, how far
 * the anchored question drifted from where it settled, and the distance
 * from the bottom at the end.
 */
export function scrollBehaviour(samples: [number, number, number, number][]) {
  let upJumps = 0;
  let largestMove = 0;
  let anchorDrift = 0;
  // The anchor settles once the send's own scroll is done: from the
  // first frame where it stops moving.
  let settledAnchor: number | null = null;
  for (let index = 1; index < samples.length; index++) {
    const [top, , , anchor] = samples[index] as [
      number,
      number,
      number,
      number,
    ];
    const [previousTop, , , previousAnchor] = samples[index - 1] as [
      number,
      number,
      number,
      number,
    ];
    const move = top - previousTop;
    largestMove = Math.max(largestMove, Math.abs(move));
    if (move < -1) {
      upJumps += 1;
    }
    if (settledAnchor === null) {
      if (
        Number.isFinite(anchor) &&
        Math.abs(anchor - previousAnchor) < 0.5 &&
        index > 3
      ) {
        settledAnchor = anchor;
      }
    } else if (Number.isFinite(anchor)) {
      anchorDrift = Math.max(anchorDrift, Math.abs(anchor - settledAnchor));
    }
  }
  const last = samples.at(-1);
  return {
    upJumps,
    largestMove,
    anchorDrift,
    endFromBottom: last ? last[1] - last[0] - last[2] : Number.NaN,
  };
}
