import { type Locator, type Page, test } from "@playwright/test";
import {
  Cdp,
  delta,
  frameStats,
  idle,
  longTasksSince,
  sidebarNav,
  signedInContext,
  startFrames,
  stopFrames,
} from "../lib/browser.mts";
import { withLoadMarks } from "../lib/load.mts";
import { cpuRates, Recorder, reps } from "../lib/record.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";

/*
 * Scenario 7: the sidebar of a user with 3,000 chats: the list on a warm
 * reload, wheel-scrolling through it (more rows load as its end comes
 * into view), and opening a row's menu and pinning a chat, each from the
 * click to the frame after the change shows.
 */

/** Click inside the page; resolve two frames after `shown()` holds. */
function timeClickUntil(
  element: Locator,
  check: { selector: string; text?: string },
): Promise<number> {
  return element.evaluate((node, { selector, text }) => {
    const frame = () =>
      new Promise<number>((resolve) => requestAnimationFrame(resolve));
    return new Promise<number>((resolve, reject) => {
      const start = performance.now();
      (node as HTMLElement).click();
      const tick = async () => {
        if (performance.now() - start > 30_000) {
          reject(new Error(`never shown: ${selector}`));
          return;
        }
        const found = [
          ...document.querySelectorAll<HTMLElement>(selector),
        ].find(
          (candidate) =>
            candidate.checkVisibility({ visibilityProperty: true }) &&
            (text === undefined ||
              (candidate.textContent ?? "").includes(text)),
        );
        if (found) {
          await frame();
          await frame();
          resolve(performance.now() - start);
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, check);
}

interface Harness {
  page: Page;
  cdp: Cdp;
  recorder: Recorder;
}

/** Reload (the list comes from the device) until the first row shows. */
async function warmReloads({ page, cdp, recorder }: Harness, cpu: number) {
  for (let round = 0; round < reps(cpu === 1 ? 4 : 3, 2); round++) {
    await cdp.cpu(cpu);
    await page.reload({ waitUntil: "commit" });
    const list = await page.waitForFunction(
      () =>
        (window as unknown as { __load: { list?: number } }).__load.list ??
        false,
      undefined,
      { timeout: 60_000, polling: 50 },
    );
    recorder.add("warm reload: list visible", cpu, "ms", [
      Number(await list.jsonValue()),
    ]);
    await cdp.cpu(1);
    await idle(page, 1500);
  }
}

/** Wheel through the list: 120 steps of 300 px, ~16 ms apart. */
async function wheelThroughList({ page, cdp, recorder }: Harness, cpu: number) {
  await cdp.cpu(1);
  await page.reload();
  await sidebarNav(page).getByRole("link").first().waitFor();
  await idle(page, 1500);
  const box = await sidebarNav(page).boundingBox();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + 200,
  );
  await cdp.cpu(cpu);
  const rowsBefore = await sidebarNav(page).getByRole("link").count();
  const since = await page.evaluate(() => performance.now());
  await startFrames(page);
  const before = await cdp.metrics();
  for (let step = 0; step < 120; step++) {
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(500);
  const after = await cdp.metrics();
  const frames = await stopFrames(page);
  const until = await page.evaluate(() => performance.now());
  const tasks = await longTasksSince(page, since, until);
  const rowsAfter = await sidebarNav(page).getByRole("link").count();
  const stats = frameStats(frames.intervals);
  recorder.addAll("list scroll", cpu, {
    "frame median": { unit: "ms", value: stats.median },
    "frame p95": { unit: "ms", value: stats.p95 },
    "frame max": { unit: "ms", value: stats.max },
    "frames over 50ms": { unit: "count", value: stats.over50 },
    "long tasks": { unit: "ms", value: tasks.total },
    "script (CDP)": { unit: "ms", value: delta(before, after).script },
    "rows before": { unit: "count", value: rowsBefore },
    "rows after": { unit: "count", value: rowsAfter },
  });
}

/** Open a row's menu and pin the chat from it; unpin (not measured). */
async function menuAndPin(
  { page, cdp, recorder }: Harness,
  cpu: number,
  pinned: SeededChat,
) {
  await cdp.cpu(1);
  await page.reload();
  await sidebarNav(page).getByRole("link").first().waitFor();
  await idle(page, 1500);
  await cdp.cpu(cpu);
  const row = sidebarNav(page).locator(`[data-chat-id="${pinned.id}"]`);
  const options = () =>
    row.first().getByRole("button", { name: `Options for ${pinned.title}` });
  const pinnedRow = page.locator(
    `[data-group="pinned"] [data-chat-id="${pinned.id}"]`,
  );
  for (let round = 0; round < reps(4, 2); round++) {
    await row.first().hover();
    recorder.add("open row menu", cpu, "ms", [
      await timeClickUntil(options(), { selector: '[role="menu"]' }),
    ]);
    const pin = page.getByRole("menuitem", { name: "Pin", exact: true });
    recorder.add("pin (click → row under Pinned)", cpu, "ms", [
      await timeClickUntil(pin, {
        selector: `[data-group="pinned"] [data-chat-id="${pinned.id}"]`,
      }),
    ]);
    await idle(page, 600);
    await row.first().hover();
    await options().click();
    await page.getByRole("menuitem", { name: "Unpin", exact: true }).click();
    await pinnedRow.waitFor({ state: "detached" });
    await idle(page, 600);
  }
}

test("sidebar with 3,000 chats", async ({ browser }) => {
  const seed = readSeed();
  const user = seed.sidebar;
  const thread = user.chats.s1 as SeededChat;
  const context = await signedInContext(browser, user);
  await withLoadMarks(context);
  const page = await context.newPage();
  const harness: Harness = {
    page,
    cdp: await Cdp.attach(page),
    recorder: new Recorder("sidebar"),
  };

  // First visit: the replica fetches and stores the list.
  await page.goto(`/chat/${thread.id}`);
  await sidebarNav(page).getByRole("link").first().waitFor();
  await idle(page, 4000);

  for (const cpu of cpuRates()) {
    await warmReloads(harness, cpu);
    for (let round = 0; round < reps(cpu === 1 ? 2 : 1, 1); round++) {
      await wheelThroughList(harness, cpu);
    }
    await menuAndPin(harness, cpu, user.chats.s2 as SeededChat);
  }
  await harness.cdp.cpu(1);
  harness.recorder.save();
  await context.close();
});
