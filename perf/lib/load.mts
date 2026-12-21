import type { BrowserContext, Page } from "@playwright/test";
import type { Cdp } from "./browser.mts";

/*
 * A hard load measured from the navigation's start (page time 0): when
 * the conversation shows, when the composer first takes typing (React
 * echoes it: the send button turns on), the main thread's blocking time
 * until then, and the scripts the page fetched.
 */

/** Installed in every page: when the conversation first shows. */
function installLoadMarks() {
  const marks: { conversation?: number; list?: number; keydowns: number[] } = {
    keydowns: [],
  };
  (window as unknown as { __load: typeof marks }).__load = marks;
  document.addEventListener(
    "keydown",
    (event) => {
      marks.keydowns.push(event.timeStamp);
    },
    true,
  );
  const check = () => {
    if (marks.list === undefined) {
      const link = document.querySelector<HTMLElement>(
        'nav[aria-label="Conversations"] a[href^="/chat/"]',
      );
      if (link?.checkVisibility({ visibilityProperty: true })) {
        marks.list = performance.now();
      }
    }
    if (marks.conversation === undefined) {
      const content = document.querySelector<HTMLElement>(
        '[data-slot="message-scroller-content"]',
      );
      const viewport = content?.parentElement;
      // The content's last child is the scroller's spacer.
      const last = content?.children[content.children.length - 2] as
        | HTMLElement
        | undefined;
      if (
        viewport &&
        last?.checkVisibility({ visibilityProperty: true }) &&
        (last.textContent ?? "").includes("END-") &&
        viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 2
      ) {
        marks.conversation = performance.now();
      }
    }
    if (marks.conversation === undefined || marks.list === undefined) {
      requestAnimationFrame(check);
    }
  };
  requestAnimationFrame(check);
}

export interface NetworkTally {
  scripts: number;
  scriptEncoded: number;
  scriptDecoded: number;
  requests: number;
  encoded: number;
  scriptFiles: { url: string; encoded: number; decoded: number }[];
}

/** Counts what the page fetches through CDP's Network domain. */
export async function tallyNetwork(cdp: Cdp): Promise<() => NetworkTally> {
  await cdp.session.send("Network.enable");
  const kinds = new Map<string, string>();
  const urls = new Map<string, string>();
  const decoded = new Map<string, number>();
  const tally: NetworkTally = {
    scripts: 0,
    scriptEncoded: 0,
    scriptDecoded: 0,
    requests: 0,
    encoded: 0,
    scriptFiles: [],
  };
  cdp.session.on("Network.responseReceived", (event) => {
    kinds.set(event.requestId, event.type);
    urls.set(event.requestId, event.response.url);
  });
  cdp.session.on("Network.dataReceived", (event) => {
    decoded.set(
      event.requestId,
      (decoded.get(event.requestId) ?? 0) + event.dataLength,
    );
  });
  cdp.session.on("Network.loadingFinished", (event) => {
    tally.requests += 1;
    tally.encoded += event.encodedDataLength;
    if (kinds.get(event.requestId) === "Script") {
      tally.scripts += 1;
      tally.scriptEncoded += event.encodedDataLength;
      tally.scriptDecoded += decoded.get(event.requestId) ?? 0;
      tally.scriptFiles.push({
        url: urls.get(event.requestId) ?? "",
        encoded: event.encodedDataLength,
        decoded: decoded.get(event.requestId) ?? 0,
      });
    }
  });
  return () => ({ ...tally, scriptFiles: [...tally.scriptFiles] });
}

export interface LoadTiming {
  conversation: number;
  list: number;
  interactive: number;
  blocking: number;
  longTasks: number;
}

/**
 * Navigate and measure. Interactive: the first keystroke (real key events)
 * after which the send button turns on within two frames; tried every
 * frame or so from the moment the field exists.
 */
export async function measureLoad(
  page: Page,
  url: string,
  options: { reload?: boolean } = {},
): Promise<LoadTiming> {
  if (options.reload) {
    await page.reload({ waitUntil: "commit" });
  } else {
    await page.goto(url, { waitUntil: "commit" });
  }
  const field = page.getByRole("textbox", { name: "Message" });
  await field.waitFor({ state: "attached", timeout: 60_000 });
  let interactive = -1;
  const deadline = Date.now() + 60_000;
  while (interactive < 0 && Date.now() < deadline) {
    const typed = await page
      .evaluate(() => {
        const textarea = document.querySelector<HTMLTextAreaElement>(
          'textarea[aria-label="Message"]',
        );
        if (!textarea) {
          return false;
        }
        textarea.focus();
        textarea.select();
        return document.activeElement === textarea;
      })
      .catch(() => false);
    if (!typed) {
      await page.waitForTimeout(10);
      continue;
    }
    await page.keyboard.press("x");
    const echoed = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const button = document.querySelector<HTMLButtonElement>(
                'button[aria-label="Send message"]',
              );
              const textarea = document.querySelector<HTMLTextAreaElement>(
                'textarea[aria-label="Message"]',
              );
              const marks = (
                window as unknown as { __load: { keydowns: number[] } }
              ).__load;
              resolve(
                button && !button.disabled && textarea?.value.includes("x")
                  ? (marks.keydowns.at(-1) ?? -1)
                  : -1,
              );
            }),
          );
        }),
    );
    if (echoed >= 0) {
      interactive = echoed;
    }
  }
  // Leave no draft behind.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.waitForFunction(
    () => {
      const marks = (window as unknown as { __load: { conversation?: number } })
        .__load;
      return marks.conversation !== undefined;
    },
    undefined,
    { timeout: 120_000, polling: 100 },
  );
  return page.evaluate((until) => {
    const marks = (
      window as unknown as { __load: { conversation: number; list?: number } }
    ).__load;
    const tasks = (
      window as unknown as { __perf: { longtasks: [number, number][] } }
    ).__perf.longtasks.filter(([at]) => at <= until);
    return {
      conversation: marks.conversation,
      list: marks.list ?? -1,
      interactive: until,
      blocking: tasks.reduce(
        (sum, [, duration]) => sum + Math.max(0, duration - 50),
        0,
      ),
      longTasks: tasks.reduce((sum, [, duration]) => sum + duration, 0),
    };
  }, interactive);
}

export async function withLoadMarks(context: BrowserContext) {
  await context.addInitScript(installLoadMarks);
}
