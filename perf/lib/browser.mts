import type {
  Browser,
  BrowserContext,
  CDPSession,
  Locator,
  Page,
} from "@playwright/test";
import type { Session } from "../../e2e/chat-helpers.mts";

/*
 * Browser plumbing for the scenarios: a context signed in as a seeded
 * user, the in-page observers every measurement reads (long tasks, layout
 * shifts, event timing), and the CDP calls (CPU throttling, network
 * latency, renderer metrics, garbage collection).
 */

/** Installed before any of the app's scripts, in every page. */
function installObservers() {
  interface PerfState {
    longtasks: [number, number][];
    shifts: [number, number][];
    events: {
      name: string;
      start: number;
      duration: number;
      processing: number;
      delay: number;
      id: number;
    }[];
    cv: [number, boolean, boolean][];
    watchCv: boolean;
  }
  const state: PerfState = {
    longtasks: [],
    shifts: [],
    events: [],
    cv: [],
    watchCv: false,
  };
  (window as unknown as { __perf: PerfState }).__perf = state;
  const observe = (
    type: string,
    take: (entry: PerformanceEntry) => void,
    extra: Record<string, unknown> = {},
  ) => {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          take(entry);
        }
      }).observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
    } catch {
      // Not supported in this browser: the metric stays empty.
    }
  };
  observe("longtask", (entry) => {
    state.longtasks.push([entry.startTime, entry.duration]);
  });
  observe("layout-shift", (entry) => {
    const shift = entry as PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
    };
    if (!shift.hadRecentInput) {
      state.shifts.push([shift.startTime, shift.value]);
    }
  });
  observe(
    "event",
    (entry) => {
      const timing = entry as PerformanceEventTiming & {
        interactionId?: number;
      };
      state.events.push({
        name: timing.name,
        start: timing.startTime,
        duration: timing.duration,
        processing: timing.processingEnd - timing.processingStart,
        delay: timing.processingStart - timing.startTime,
        id: timing.interactionId ?? 0,
      });
    },
    { durationThreshold: 16 },
  );
  // An item of the message list painted late: it stopped being skipped by
  // `content-visibility` while already inside the scroller's viewport.
  document.addEventListener(
    "contentvisibilityautostatechange",
    (event) => {
      if (!state.watchCv) {
        return;
      }
      const target = event.target as HTMLElement;
      const viewport = target.closest(
        '[data-slot="message-scroller-viewport"]',
      );
      let inView = false;
      if (viewport) {
        const box = target.getBoundingClientRect();
        const view = viewport.getBoundingClientRect();
        inView = box.bottom > view.top && box.top < view.bottom;
      }
      state.cv.push([
        event.timeStamp,
        (event as Event & { skipped: boolean }).skipped,
        inView,
      ]);
    },
    true,
  );
}

export async function signedInContext(
  browser: Browser,
  session: Session,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    baseURL: session.baseURL,
  });
  await context.addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        url: session.baseURL,
      };
    }),
  );
  await context.addInitScript(installObservers);
  return context;
}

export interface RendererMetrics {
  script: number;
  layout: number;
  style: number;
  task: number;
  heap: number;
  nodes: number;
}

export class Cdp {
  readonly session: CDPSession;

  private constructor(session: CDPSession) {
    this.session = session;
  }

  static async attach(page: Page): Promise<Cdp> {
    const session = await page.context().newCDPSession(page);
    await session.send("Performance.enable");
    return new Cdp(session);
  }

  async cpu(rate: number) {
    await this.session.send("Emulation.setCPUThrottlingRate", { rate });
  }

  /** Added latency per request (ms); 0 = none. */
  async latency(ms: number) {
    await this.session.send("Network.enable");
    await this.session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: ms,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
  }

  /** Busy times in ms (script, layout, style recalc, all tasks), heap MB. */
  async metrics(): Promise<RendererMetrics> {
    const { metrics } = await this.session.send("Performance.getMetrics");
    const value = (name: string) =>
      metrics.find((metric) => metric.name === name)?.value ?? 0;
    return {
      script: value("ScriptDuration") * 1000,
      layout: value("LayoutDuration") * 1000,
      style: value("RecalcStyleDuration") * 1000,
      task: value("TaskDuration") * 1000,
      heap: value("JSHeapUsedSize") / 1024 / 1024,
      nodes: value("Nodes"),
    };
  }

  async gc() {
    await this.session.send("HeapProfiler.enable");
    await this.session.send("HeapProfiler.collectGarbage");
    await this.session.send("HeapProfiler.collectGarbage");
  }

  async detach() {
    await this.session.detach().catch(() => undefined);
  }
}

export function delta(before: RendererMetrics, after: RendererMetrics) {
  return {
    script: after.script - before.script,
    layout: after.layout - before.layout,
    style: after.style - before.style,
    task: after.task - before.task,
  };
}

export const sidebarNav = (page: Page) =>
  page.getByRole("navigation", { name: "Conversations" });

export const chatLink = (page: Page, title: string) =>
  sidebarNav(page).getByRole("link", { name: title, exact: true });

export const composer = (page: Page) =>
  page.getByRole("textbox", { name: "Message" });

/** Long tasks since `from` (page time): total, count, blocking time. */
export async function longTasksSince(page: Page, from: number, to?: number) {
  return page.evaluate(
    ([start, end]) => {
      const tasks = (
        window as unknown as { __perf: { longtasks: [number, number][] } }
      ).__perf.longtasks.filter(
        ([at]) => at >= start && (end === null || at <= end),
      );
      return {
        count: tasks.length,
        total: tasks.reduce((sum, [, duration]) => sum + duration, 0),
        blocking: tasks.reduce(
          (sum, [, duration]) => sum + Math.max(0, duration - 50),
          0,
        ),
        longest: tasks.reduce(
          (max, [, duration]) => Math.max(max, duration),
          0,
        ),
      };
    },
    [from, to ?? null] as const,
  );
}

export interface SwitchTiming {
  start: number;
  /** Frame after the target's first message is in the DOM. */
  firstPaint: number;
  /** Two frames after the last message is visible and scrolled to the end. */
  complete: number;
  /** Last DOM change or layout shift before 150 ms of quiet. */
  settled: number;
  /** The quiet window never came (capped). */
  unsettled: boolean;
}

/**
 * Click `link` inside the page and time the switch to the chat whose
 * messages are `ids` (the last one ends with `endMarker`). Measured with
 * performance.now() from the click; checked on every frame.
 */
export function timeClick(
  link: Locator,
  target: { ids: string[]; endMarker: string },
  timeoutMs = 120_000,
): Promise<SwitchTiming> {
  return link.evaluate(
    (element, { ids, endMarker, timeoutMs: limit }) => {
      const lastId = ids.at(-1) ?? "";
      const anySelector = [ids[0], ids[Math.floor(ids.length / 2)], lastId]
        .map((id) => `[data-message-id="${id}"]`)
        .join(",");
      const frame = () =>
        new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const ignored = new Set(["data-autoscrolling", "data-scrollable"]);
      const perf = (
        window as unknown as { __perf: { shifts: [number, number][] } }
      ).__perf;

      /** The last message shows in the viewport, scrolled to the end. */
      const done = () => {
        const last = document.querySelector<HTMLElement>(
          `[data-message-id="${lastId}"]`,
        );
        const viewport = last?.closest<HTMLElement>(
          '[data-slot="message-scroller-viewport"]',
        );
        if (!(last && viewport)) {
          return false;
        }
        const box = last.getBoundingClientRect();
        const view = viewport.getBoundingClientRect();
        const atEnd =
          viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <=
          2;
        return (
          atEnd &&
          box.bottom > view.top &&
          box.top < view.bottom &&
          last.checkVisibility({ visibilityProperty: true }) &&
          (last.textContent ?? "").includes(endMarker)
        );
      };

      /** The last DOM change or layout shift before 150 ms of quiet. */
      const quiet = async () => {
        let last = performance.now();
        const observer = new MutationObserver((records) => {
          const counts = records.some(
            (record) =>
              record.type !== "attributes" ||
              !ignored.has(record.attributeName ?? ""),
          );
          if (counts) {
            last = performance.now();
          }
        });
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
        const cap = performance.now() + 4000;
        while (performance.now() - last < 150 && performance.now() < cap) {
          await new Promise((wait) => setTimeout(wait, 25));
          last = Math.max(last, perf.shifts.at(-1)?.[0] ?? 0);
        }
        observer.disconnect();
        return { last, capped: performance.now() >= cap };
      };

      return new Promise<SwitchTiming>((resolve, reject) => {
        const start = performance.now();
        let firstSeen = false;
        let firstPaint = -1;
        const finish = async () => {
          await frame();
          await frame();
          const complete = performance.now() - start;
          const settled = await quiet();
          resolve({
            start,
            firstPaint,
            complete,
            settled: Math.max(complete, settled.last - start),
            unsettled: settled.capped,
          });
        };
        const tick = (now: number) => {
          if (performance.now() - start > limit) {
            reject(new Error(`switch timed out: ${endMarker}`));
            return;
          }
          if (firstSeen && firstPaint < 0) {
            firstPaint = now - start;
          }
          firstSeen ||= document.querySelector(anySelector) !== null;
          if (firstPaint >= 0 && done()) {
            finish().catch(reject);
            return;
          }
          requestAnimationFrame(tick);
        };
        (element as HTMLElement).click();
        requestAnimationFrame(tick);
      });
    },
    { ...target, timeoutMs },
  );
}

/** Wait until the chat's last message shows at the end of the list. */
export async function waitForChat(
  page: Page,
  target: { ids: string[]; endMarker: string },
  timeoutMs = 120_000,
) {
  const lastId = target.ids.at(-1) ?? "";
  await page.waitForFunction(
    ([id, marker]) => {
      const last = document.querySelector<HTMLElement>(
        `[data-message-id="${id}"]`,
      );
      const viewport = last?.closest<HTMLElement>(
        '[data-slot="message-scroller-viewport"]',
      );
      return Boolean(
        last &&
          viewport &&
          last.checkVisibility({ visibilityProperty: true }) &&
          (last.textContent ?? "").includes(marker) &&
          viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <=
            2,
      );
    },
    [lastId, target.endMarker] as const,
    { timeout: timeoutMs, polling: "raf" },
  );
}

/** Let the page go quiet (pending effects, idle callbacks, disk writes). */
export async function idle(page: Page, ms = 300) {
  await page.waitForTimeout(ms);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestIdleCallback(() => resolve(), { timeout: 2000 }),
      ),
  );
}

/** Frame intervals between `start()` and `stop()`, from a rAF loop. */
export async function startFrames(page: Page) {
  await page.evaluate(() => {
    const store = window as unknown as {
      __frames?: {
        times: number[];
        scroll: [number, number, number, number][];
        running: boolean;
      };
    };
    const frames = {
      times: [] as number[],
      scroll: [] as [number, number, number, number][],
      running: true,
    };
    store.__frames = frames;
    /**
     * The latest user message's item (the scroll anchor), from the end. By
     * its role, not `data-scroll-anchor`: the questions a chat opened with
     * are not anchors, and a search for one would walk every item on every
     * frame (harness work counted in the page's script time).
     */
    const anchorOf = (viewport: Element) => {
      let anchor = viewport.querySelector(
        '[data-slot="message-scroller-content"]',
      )?.lastElementChild;
      while (
        anchor &&
        anchor.firstElementChild?.getAttribute("data-role") !== "user"
      ) {
        anchor = anchor.previousElementSibling;
      }
      return anchor ?? null;
    };
    const loop = (now: number) => {
      if (!frames.running) {
        return;
      }
      frames.times.push(now);
      const viewport = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-slot="message-scroller-viewport"]',
        ),
      ].find((element) => element.checkVisibility());
      if (viewport) {
        const anchor = anchorOf(viewport);
        const top = viewport.getBoundingClientRect().top;
        frames.scroll.push([
          viewport.scrollTop,
          viewport.scrollHeight,
          viewport.clientHeight,
          anchor ? anchor.getBoundingClientRect().top - top : Number.NaN,
        ]);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

export interface FrameReport {
  intervals: number[];
  /** Per frame: scrollTop, scrollHeight, clientHeight, anchor's top. */
  scroll: [number, number, number, number][];
  start: number;
  end: number;
}

export async function stopFrames(page: Page): Promise<FrameReport> {
  return page.evaluate(() => {
    const store = window as unknown as {
      __frames: {
        times: number[];
        scroll: [number, number, number, number][];
        running: boolean;
      };
    };
    const frames = store.__frames;
    frames.running = false;
    const intervals = frames.times
      .slice(1)
      .map((time, index) => time - (frames.times[index] as number));
    return {
      intervals,
      scroll: frames.scroll,
      start: frames.times[0] ?? 0,
      end: frames.times.at(-1) ?? 0,
    };
  });
}

/** Frame statistics: median, p95, p99, max interval, frames over 50 ms. */
export function frameStats(intervals: readonly number[]) {
  const sorted = [...intervals].sort((a, b) => a - b);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
  return {
    frames: sorted.length,
    median: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted.at(-1) ?? 0,
    over50: sorted.filter((interval) => interval > 50).length,
  };
}
