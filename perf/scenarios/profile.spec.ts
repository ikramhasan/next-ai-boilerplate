import { test } from "@playwright/test";
import { database } from "../../e2e/chat-helpers.mts";
import {
  Cdp,
  chatLink,
  composer,
  delta,
  idle,
  type RendererMetrics,
  sidebarNav,
  signedInContext,
  timeClick,
  waitForChat,
} from "../lib/browser.mts";
import { measureLoad, withLoadMarks } from "../lib/load.mts";
import {
  type CpuProfile,
  type ProfileGroup,
  saveProfile,
  startProfile,
  stopProfile,
  writeReport,
} from "../lib/profile.mts";
import { readSeed, type SeededChat } from "../lib/seed.mts";
import { allowTurns, send } from "../lib/turns.mts";

/*
 * `pnpm perf -- --only profile`: CPU profiles of the slow paths, saved to
 * perf/results/profiles/<label>/ (open a .cpuprofile in Chrome DevTools'
 * Performance panel), with a summary of where the main thread's time goes
 * (summary.md). Never part of the default run. Mapped to modules only on a
 * build with source maps (perf/README.md, "Profiling build").
 */

const LABEL = process.env.PERF_LABEL ?? "profile";
const DIRECTORY = `perf/results/profiles/${LABEL}`;

interface Captured {
  profile: CpuProfile;
  wallMs: number;
  busy: ReturnType<typeof delta>;
}

/**
 * Profile `action` (which returns its wall time). A reload starts the
 * renderer's metrics again from zero: then they are read as they are.
 */
async function capture(
  cdp: Cdp,
  action: () => Promise<number>,
  { reloads = false } = {},
): Promise<Captured> {
  const zero: RendererMetrics = {
    script: 0,
    layout: 0,
    style: 0,
    task: 0,
    heap: 0,
    nodes: 0,
  };
  const before = reloads ? zero : await cdp.metrics();
  await startProfile(cdp);
  const wallMs = await action();
  const profile = await stopProfile(cdp);
  const after = await cdp.metrics();
  return { profile, wallMs, busy: delta(before, after) };
}

test("profiles", async ({ browser }) => {
  test.setTimeout(1_200_000);
  const seed = readSeed();
  const chats = seed.main.chats;
  const pivot = chats.pivot as SeededChat;
  const target = (chat: SeededChat) => ({
    ids: chat.messageIds,
    endMarker: chat.endMarker,
  });
  const context = await signedInContext(browser, seed.main);
  await withLoadMarks(context);
  const page = await context.newPage();
  const cdp = await Cdp.attach(page);
  const groups: ProfileGroup[] = [];
  const keep = (name: string, label: string, captured: Captured[]) => {
    const files = captured.map((item, index) => {
      saveProfile(DIRECTORY, `${name}-${index + 1}`, item.profile);
      return `${name}-${index + 1}.cpuprofile`;
    });
    groups.push({
      label,
      files,
      wallMs: captured.map((item) => item.wallMs),
      busy: captured.map((item) => item.busy),
    });
  };

  const openChat = async (chat: SeededChat) => {
    await chatLink(page, chat.title).click();
    await waitForChat(page, target(chat));
    await idle(page, 400);
  };
  await page.goto(`/chat/${pivot.id}`);
  await waitForChat(page, target(pivot));
  for (const key of ["t30", "t200"]) {
    await openChat(chats[key] as SeededChat);
    await openChat(pivot);
  }

  // a, b: switching into a thread already in memory.
  const switches = async (key: string, cpu: number, count: number) => {
    const chat = chats[key] as SeededChat;
    await cdp.cpu(cpu);
    const captured: Captured[] = [];
    for (let round = 0; round < count; round++) {
      await openChat(pivot);
      captured.push(
        await capture(cdp, async () => {
          const timing = await timeClick(
            chatLink(page, chat.title),
            target(chat),
          );
          return timing.settled;
        }),
      );
    }
    await cdp.cpu(1);
    await openChat(pivot);
    return captured;
  };
  keep(
    "a-switch-t200-1x",
    "a. Switch into the 200-message thread (in memory), 1x",
    await switches("t200", 1, 3),
  );
  keep(
    "a-switch-t200-4x",
    "a. Switch into the 200-message thread (in memory), 4x",
    await switches("t200", 4, 2),
  );
  keep(
    "b-switch-t30-1x",
    "b. Switch into the 30-message thread (in memory), 1x",
    await switches("t30", 1, 5),
  );

  // c: one second of mock:long streaming into the 200-message thread.
  const db = await database();
  const stream = chats.stream200 as SeededChat;
  const streamed: Captured[] = [];
  for (let round = 0; round < 2; round++) {
    await page.goto(`/chat/${stream.id}`);
    await page.locator('[data-slot="message-scroller-viewport"]').waitFor();
    await idle(page, 800);
    await allowTurns(db, seed.main.userId);
    await send(page, "Tell me more mock:long");
    await page.waitForFunction(
      () =>
        (
          [...document.querySelectorAll<HTMLElement>('[data-role="assistant"]')]
            .filter((element) => element.checkVisibility())
            .at(-1)
            ?.querySelector('[data-slot="markdown"]')?.textContent ?? ""
        ).length > 200,
      undefined,
      { polling: "raf", timeout: 60_000 },
    );
    streamed.push(
      await capture(cdp, async () => {
        await page.waitForTimeout(1000);
        return 1000;
      }),
    );
    await page.waitForFunction(
      () =>
        [
          ...document.querySelectorAll<HTMLElement>(
            '[data-slot="message-scroller-viewport"]',
          ),
        ]
          .find((element) => element.checkVisibility())
          ?.getAttribute("aria-busy") === "false",
      undefined,
      { timeout: 60_000 },
    );
  }
  keep(
    "c-stream-t200",
    "c. One second of mock:long streaming into the 200-message thread, 1x",
    streamed,
  );
  await db.end();

  // d: typing 20 characters with the 200-message thread open.
  const t200 = chats.t200 as SeededChat;
  await page.goto(`/chat/${t200.id}`);
  await waitForChat(page, target(t200));
  await idle(page, 1000);
  const typed: Captured[] = [];
  for (let round = 0; round < 2; round++) {
    await composer(page).click();
    await idle(page, 300);
    typed.push(
      await capture(cdp, async () => {
        const started = Date.now();
        await page.keyboard.type("twenty characters ok", { delay: 80 });
        await page.waitForTimeout(200);
        return Date.now() - started;
      }),
    );
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
  }
  keep(
    "d-typing-t200",
    "d. Typing 20 characters with the 200-message thread open, 1x",
    typed,
  );

  // e: hydration on a warm hard load of the 200-message thread.
  const loads: Captured[] = [];
  for (let round = 0; round < 3; round++) {
    await idle(page, 1000);
    loads.push(
      await capture(
        cdp,
        async () => {
          const timing = await measureLoad(page, `/chat/${t200.id}`, {
            reload: true,
          });
          return Math.max(timing.conversation, timing.interactive);
        },
        { reloads: true },
      ),
    );
  }
  keep(
    "e-warm-load-t200",
    "e. Warm hard load of the 200-message thread (to visible and interactive), 1x",
    loads,
  );

  // f (extra): wheel-scrolling the 1000-message thread, 5,000 px up.
  const t1000 = chats.t1000 as SeededChat;
  await page.goto(`/chat/${t1000.id}`);
  await waitForChat(page, target(t1000));
  await idle(page, 1000);
  const box = await page
    .locator('[data-slot="message-scroller-viewport"]')
    .boundingBox();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  keep(
    "f-scroll-t1000",
    "f. Wheel-scrolling 5,000 px up the 1000-message thread, 1x",
    [
      await capture(cdp, async () => {
        const started = Date.now();
        for (let step = 0; step < 42; step++) {
          await page.mouse.wheel(0, -120);
          await page.waitForTimeout(16);
        }
        await page.waitForTimeout(300);
        return Date.now() - started;
      }),
    ],
  );

  // g (extra): the 3,000-chat user's sidebar, wheel-scrolled as in the
  // sidebar scenario (more rows are revealed as its end comes into view).
  const sidebarContext = await signedInContext(browser, seed.sidebar);
  const sidebarPage = await sidebarContext.newPage();
  const sidebarCdp = await Cdp.attach(sidebarPage);
  const thread = seed.sidebar.chats.s1 as SeededChat;
  await sidebarPage.goto(`/chat/${thread.id}`);
  await sidebarNav(sidebarPage).getByRole("link").first().waitFor();
  await idle(sidebarPage, 4000);
  const navBox = await sidebarNav(sidebarPage).boundingBox();
  await sidebarPage.mouse.move(
    (navBox?.x ?? 0) + (navBox?.width ?? 0) / 2,
    (navBox?.y ?? 0) + 200,
  );
  keep(
    "g-sidebar-scroll",
    "g. Wheel-scrolling the sidebar's 3,000-chat list (120 steps of 300 px), 1x",
    [
      await capture(sidebarCdp, async () => {
        const started = Date.now();
        for (let step = 0; step < 120; step++) {
          await sidebarPage.mouse.wheel(0, 300);
          await sidebarPage.waitForTimeout(16);
        }
        await sidebarPage.waitForTimeout(500);
        return Date.now() - started;
      }),
    ],
  );
  await sidebarContext.close();

  writeReport(DIRECTORY, LABEL, groups);
  await context.close();
});
