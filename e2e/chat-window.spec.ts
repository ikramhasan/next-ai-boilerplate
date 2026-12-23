import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { letTimePass } from "./admin-helpers.mts";
import {
  database,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The message window (src/lib/chat-ui/message-window.ts): a long thread
 * mounts its recent end, the same on the server and in the browser;
 * earlier turns are mounted above as the reader scrolls up, without the
 * view moving; anything that asks for an earlier message (a search result,
 * the Home key, a version switch on it) mounts it first.
 */

test.setTimeout(180_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !turnstileFrameNotLoaded(message)
    ) {
      problems.push(message.text());
    }
  });
  page.on("pageerror", (error) => problems.push(error.message));
  return problems;
}

async function addSessionCookies(context: BrowserContext, session: Session) {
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
}

const PARAGRAPH =
  "This paragraph makes the answer tall enough that a few of them fill " +
  "the screen, so the thread scrolls a long way. ";

interface SeededThread {
  chatId: string;
  /** Message ids in order: question, answer, question, answer, … */
  ids: string[];
  /** The second version of the answer `versionOf` (when asked for). */
  version?: string;
}

/**
 * A chat of `turns` questions and answers on one branch ("Question 7",
 * "Answer 7 …"); with `versionOf`, that turn's answer has a second
 * version ("Other answer"), not the selected one.
 */
async function seedThread(
  userId: string,
  title: string,
  turns: number,
  options: { versionOf?: number; word?: { turn: number; text: string } } = {},
): Promise<SeededThread> {
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  const ids: string[] = [];
  const rows: unknown[][] = [];
  let parent: string | null = null;
  let version: string | undefined;
  for (let turn = 1; turn <= turns; turn++) {
    const question = crypto.randomUUID();
    const answer = crypto.randomUUID();
    const extra = options.word?.turn === turn ? ` ${options.word.text}` : "";
    const age = (turns - turn) * 20;
    rows.push(
      [question, parent, "user", `Question ${turn}${extra}`, age + 10],
      [
        answer,
        question,
        "assistant",
        `Answer ${turn}.\n\n${PARAGRAPH.repeat(3)}\n\n${PARAGRAPH.repeat(2)}`,
        age + 5,
      ],
    );
    if (options.versionOf === turn) {
      version = crypto.randomUUID();
      rows.push([version, question, "assistant", "Other answer", age]);
    }
    ids.push(question, answer);
    parent = answer;
  }
  for (const [id, parentId, role, text, age] of rows) {
    await db.query(
      `insert into message (id, chat_id, parent_id, role, parts, status, created_at)
       values ($1, $2, $3, $4, $5, 'completed', now() - make_interval(secs => $6))`,
      [
        id,
        chatId,
        parentId,
        role,
        JSON.stringify([{ type: "text", text }]),
        age,
      ],
    );
  }
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    parent,
    chatId,
  ]);
  return { chatId, ids, version };
}

const viewport = (page: Page) =>
  page
    .locator('[data-slot="message-scroller-viewport"]')
    .filter({ visible: true });

/** The ids of the messages the visible list has mounted, in order. */
function mountedIds(page: Page) {
  return viewport(page).evaluate((element) =>
    Array.from(
      element.querySelectorAll<HTMLElement>(
        '[data-slot="message-scroller-content"] > [data-message-id]',
      ),
      (item) => item.dataset.messageId ?? "",
    ),
  );
}

async function openAtEnd(page: Page, thread: SeededThread, search = "") {
  await page.goto(`/chat/${thread.chatId}${search}`, {
    waitUntil: "networkidle",
  });
  const last = page
    .locator(`[data-message-id="${thread.ids.at(-1)}"]`)
    .filter({ visible: true });
  await expect(last).toBeInViewport();
}

interface FrameWatch {
  /** Per frame: scrollTop, mounted count, tracked id, its top. */
  frames: [number, number, string | null, number | null][];
}

/**
 * From now on, at every frame: the viewport's scrollTop, how many messages
 * are mounted, and the first message in view with its top. Tracked by id,
 * so a frame where the same message moved can be compared with the last.
 */
async function watchFrames(page: Page) {
  await viewport(page).evaluate((element) => {
    const watch: FrameWatch = { frames: [] };
    (window as unknown as { frameWatch: FrameWatch }).frameWatch = watch;
    const tick = () => {
      const items = element.querySelectorAll<HTMLElement>(
        '[data-slot="message-scroller-content"] > [data-message-id]',
      );
      const bounds = element.getBoundingClientRect();
      let seen: HTMLElement | null = null;
      for (const item of items) {
        const box = item.getBoundingClientRect();
        if (box.bottom > bounds.top + 1 && box.top < bounds.bottom) {
          seen = item;
          break;
        }
      }
      watch.frames.push([
        element.scrollTop,
        items.length,
        seen?.dataset.messageId ?? null,
        seen ? seen.getBoundingClientRect().top : null,
      ]);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function readFrames(page: Page) {
  return page.evaluate(
    () => (window as unknown as { frameWatch: FrameWatch }).frameWatch.frames,
  );
}

/** The largest moves of a tracked message between two frames, by sign. */
function moves(frames: FrameWatch["frames"]) {
  let down = 0;
  let up = 0;
  let added = 0;
  for (let index = 1; index < frames.length; index++) {
    const [, count, id, top] = frames[index] ?? [];
    const [, before, previousId, previousTop] = frames[index - 1] ?? [];
    if (count !== before) {
      added += 1;
    }
    if (id && id === previousId && top != null && previousTop != null) {
      down = Math.max(down, top - previousTop);
      up = Math.min(up, top - previousTop);
    }
  }
  return { down, up, added };
}

test("a long thread opens at its end with its recent part, as the server rendered it", async ({
  browser,
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "window-open");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window open", 60);

  // Without JavaScript: the server's HTML holds the last turns only.
  const noScript = await browser.newContext({ javaScriptEnabled: false });
  await addSessionCookies(noScript, session);
  const htmlPage = await noScript.newPage();
  await htmlPage.goto(`/chat/${thread.chatId}`);
  const served = await htmlPage
    .locator('[data-slot="message-scroller-content"] > [data-message-id]')
    .evaluateAll((items) =>
      items.map((item) => (item as HTMLElement).dataset.messageId ?? ""),
    );
  await noScript.close();
  expect(served.length).toBeGreaterThan(2);
  expect(served.length).toBeLessThan(20);
  expect(served).toEqual(thread.ids.slice(-served.length));

  // Hydrated: the same messages, no more, and nothing to warn about.
  await openAtEnd(page, thread);
  await letTimePass(page, 500);
  expect(await mountedIds(page)).toEqual(served);
  expect(problems).toEqual([]);
});

test("scrolling up mounts earlier turns without moving the view", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "window-scroll");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window scroll", 80);
  await openAtEnd(page, thread);
  const opened = (await mountedIds(page)).length;

  // Held still near the top of what is mounted: turns are added above and
  // the message in view stays exactly where it is.
  await watchFrames(page);
  await viewport(page).evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        // After a frame, so the move itself is not compared.
        requestAnimationFrame(() => {
          element.scrollTop = 40;
          resolve();
        });
      }),
  );
  await expect
    .poll(async () => (await mountedIds(page)).length)
    .toBeGreaterThan(opened);
  await letTimePass(page, 300);
  const still = moves(await readFrames(page));
  expect(still.added).toBeGreaterThan(0);
  expect(still.down).toBeLessThanOrEqual(1);
  expect(still.up).toBeGreaterThanOrEqual(-1);

  // Wheeled up: the view only ever moves by the scroll, never by a turn
  // added above it, and never reaches a hard stop at the top.
  const box = await viewport(page).boundingBox();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await watchFrames(page);
  for (let step = 0; step < 60; step++) {
    await page.mouse.wheel(0, -100);
    await letTimePass(page, 16);
  }
  await letTimePass(page, 500);
  const frames = await readFrames(page);
  const wheeled = moves(frames);
  expect(wheeled.added).toBeGreaterThan(0);
  expect(wheeled.down).toBeLessThan(150);
  expect(wheeled.up).toBeGreaterThanOrEqual(-1);
  expect(frames.some(([top]) => top <= 0)).toBe(false);
  expect(problems).toEqual([]);
});

test("Home goes to the first message, End back to the last", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "window-home");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window home", 50);
  await openAtEnd(page, thread);

  await viewport(page).focus();
  await page.keyboard.press("Home");
  const first = page
    .locator(`[data-message-id="${thread.ids[0]}"]`)
    .filter({ visible: true });
  await expect(first).toBeInViewport();
  await expect
    .poll(() => viewport(page).evaluate((element) => element.scrollTop))
    .toBeLessThan(2);
  expect(await mountedIds(page)).toEqual(thread.ids);

  await page.keyboard.press("End");
  await expect(
    page
      .locator(`[data-message-id="${thread.ids.at(-1)}"]`)
      .filter({ visible: true }),
  ).toBeInViewport();
});

test("a link to an early message opens at it, and search mounts one first", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "window-focus");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window focus", 60, {
    word: { turn: 3, text: "about the quokka" },
  });
  const early = thread.ids[4] ?? "";

  // A hard load with `?m=`: the window reaches back to it.
  await page.goto(`/chat/${thread.chatId}?m=${early}`);
  const target = page
    .locator(`[data-message-id="${early}"]`)
    .filter({ visible: true });
  await expect(target).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`/chat/${thread.chatId}$`));

  // The chat already open at its end: the search result is mounted first,
  // then shown.
  await openAtEnd(page, thread);
  expect(await mountedIds(page)).not.toContain(early);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search chats…").fill("quokka");
  const result = page.getByRole("option", { name: /Window focus/ });
  await expect(result).toContainText("quokka");
  await page.keyboard.press("Enter");
  await expect(target).toBeInViewport();
  await expect(target).toHaveAttribute("data-search-focus");
  expect(problems).toEqual([]);
});

test("the timeline shows in the margin, previews a turn and goes to it", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "window-timeline");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window timeline", 30);
  await openAtEnd(page, thread);

  const timeline = page
    .locator('[data-slot="conversation-timeline"]')
    .filter({ visible: true });
  const ticks = timeline.getByRole("button");
  await expect(ticks).toHaveCount(30);
  await expect(timeline).toHaveCSS("opacity", "0");

  // The pointer in the margin brings it up, at the turn in view.
  const rail = await timeline.boundingBox();
  if (!rail) {
    throw new Error("The timeline has no box.");
  }
  let nudge = 0;
  await expect
    .poll(async () => {
      nudge = 1 - nudge;
      await page.mouse.move(rail.x + rail.width + 40, rail.y + nudge);
      return timeline.getAttribute("data-shown");
    })
    .toBe("true");
  await expect(timeline).toHaveCSS("opacity", "1");
  await expect(ticks.last()).toHaveAttribute("aria-current", "true");

  // The wheel over it scrolls the conversation.
  const last = page
    .locator(`[data-message-id="${thread.ids.at(-1)}"]`)
    .filter({ visible: true });
  const topOfLast = async () => (await last.boundingBox())?.y ?? 0;
  const before = await topOfLast();
  await ticks.last().hover();
  await page.mouse.wheel(0, -300);
  await expect.poll(topOfLast).toBeGreaterThan(before + 200);

  // A tick opens its turn's card, mounted or not, and goes there.
  const early = thread.ids[2] ?? "";
  expect(await mountedIds(page)).not.toContain(early);
  await ticks.nth(1).hover();
  const card = page.locator('[data-slot="timeline-card"]');
  await expect(card).toContainText("Question 2");
  await expect(card).toContainText("Answer 2.");
  await ticks.nth(1).click();
  const target = page
    .locator(`[data-message-id="${early}"]`)
    .filter({ visible: true });
  await expect(target).toBeInViewport();
  await expect(ticks.nth(1)).toHaveAttribute("aria-current", "true");
  // At the top of the view, also once the turn above it is mounted (it
  // used to push the question down as it took its real height).
  await expect.poll(() => mountedIds(page)).toContain(thread.ids[0]);
  await letTimePass(page, 300);
  const { y: viewTop } = (await viewport(page).boundingBox()) ?? { y: 0 };
  expect((await target.boundingBox())?.y).toBeLessThan(viewTop + 24);

  // Out of the margin it goes away.
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.hover();
  await expect(card).toHaveCount(0);
  await expect(timeline).toHaveCSS("opacity", "0");

  // From the keyboard: Tab reaches one tick, the arrows the others.
  await ticks.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await expect(ticks.nth(2)).toBeFocused();
  await expect(timeline).toHaveCSS("opacity", "1");
  await expect(card).toContainText("Question 3");
  // One stop, the tick in focus: Tab leaves the timeline from any of them.
  await expect(timeline.locator('[tabindex="0"]')).toHaveCount(1);
  await expect(ticks.nth(2)).toHaveAttribute("tabindex", "0");

  // More ticks than fit: at their end the wheel goes on to the messages.
  await page.setViewportSize({ width: 1280, height: 480 });
  await ticks.first().hover();
  await expect.poll(() => timeline.evaluate((nav) => nav.scrollTop)).toBe(0);
  expect(
    await timeline.evaluate((nav) => nav.scrollHeight > nav.clientHeight),
  ).toBe(true);
  const topOfTarget = async () => (await target.boundingBox())?.y ?? 0;
  const top = await topOfTarget();
  await page.mouse.wheel(0, -80);
  await expect.poll(topOfTarget).toBeGreaterThan(top + 60);

  // No room for it on a phone.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(timeline).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("the timeline scrolls and jumps while an answer streams", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "timeline-live");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Timeline live", 30);
  await openAtEnd(page, thread);
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Go on mock:slow");
  await composer.press("Enter");
  const ticks = page
    .locator('[data-slot="timeline-tick"]')
    .filter({ visible: true });
  await expect(ticks).toHaveCount(31);
  const answer = page
    .locator('[data-role="assistant"]')
    .filter({ visible: true })
    .last();
  await expect(answer).not.toContainText("Answer 30");
  await expect(answer).toContainText(/\w+ \w+ \w+/);

  const early = page
    .locator(`[data-message-id="${thread.ids[2]}"]`)
    .filter({ visible: true });
  // Focused first: the timeline takes the pointer only while it shows.
  await ticks.nth(1).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(early).toBeInViewport();

  // The answer goes on and leaves the view alone, after a wheel step too
  // (up: the question moves down).
  await expect.poll(() => mountedIds(page)).toContain(thread.ids[0]);
  await ticks.nth(1).hover();
  const topOfEarly = async () => (await early.boundingBox())?.y ?? 0;
  const landed = await topOfEarly();
  await page.mouse.wheel(0, -100);
  await expect.poll(topOfEarly).toBeGreaterThan(landed + 90);
  const length = async () => (await answer.textContent())?.length ?? 0;
  const y = await topOfEarly();
  const written = await length();
  await expect.poll(length).toBeGreaterThan(written);
  expect(Math.abs((await topOfEarly()) - y)).toBeLessThan(2);
  await expect(early).toBeInViewport();
  expect(problems).toEqual([]);
});

test("a version of an early answer switches, and the new last answer regenerates", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "window-version");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Window version", 40, {
    versionOf: 2,
  });
  await openAtEnd(page, thread);

  // Scrolled up to it (mounted as the view goes there).
  await viewport(page).focus();
  await page.keyboard.press("Home");
  const answer = page
    .locator(`[data-message-id="${thread.ids[3]}"]`)
    .filter({ visible: true });
  await expect(answer).toBeVisible();
  const versions = answer.getByRole("group", { name: "Response version" });
  await expect(versions).toContainText("1/2");
  await versions.getByRole("button", { name: "Next version" }).click();

  // The other version is now the end of the conversation.
  const other = page
    .locator(`[data-message-id="${thread.version}"]`)
    .filter({ visible: true });
  await expect(other).toContainText("Other answer", { timeout: 15_000 });
  await expect(
    page
      .locator('[data-role="assistant"]')
      .filter({ visible: true, hasText: "Answer 3." }),
  ).toHaveCount(0);

  // It is the latest answer: it can be answered again.
  await other.getByRole("button", { name: "Regenerate" }).click();
  const answers = page
    .locator('[data-role="assistant"]')
    .filter({ visible: true });
  await expect(answers.last()).not.toContainText("Other answer");
  await expect(answers.last()).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });
  await expect(answers.last()).toBeInViewport();
  expect(problems).toEqual([]);
});

test("a search result's tint does not come back with its kept chat", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "window-tint");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Tinted chat", 30, {
    word: { turn: 2, text: "about the wombat" },
  });
  await seedThread(session.userId, "Plain chat", 2);
  await openAtEnd(page, thread);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search chats…").fill("wombat");
  await expect(page.getByRole("option", { name: /Tinted chat/ })).toContainText(
    "wombat",
  );
  await page.keyboard.press("Enter");
  const target = page
    .locator(`[data-message-id="${thread.ids[2]}"]`)
    .filter({ visible: true });
  await expect(target).toHaveAttribute("data-search-focus");

  // Away at once, back after the tint would have faded.
  const sidebar = page.getByRole("navigation", { name: "Conversations" });
  await sidebar.getByRole("link", { name: "Plain chat" }).click();
  await expect(page.getByText("Question 2", { exact: true })).toBeVisible();
  await letTimePass(page, 2000);
  await sidebar.getByRole("link", { name: "Tinted chat" }).click();
  await expect(target).toBeVisible();
  // At once, not after a second tint has faded.
  expect(await target.getAttribute("data-search-focus")).toBeNull();
});

test("a shared chat's page shows the whole conversation", async ({
  browser,
  baseURL,
}) => {
  // The window is the chat screen's: the shared page (and the admin's
  // read-only view) is a page-scrolled document of every message.
  const session = await signIn(db, baseURL ?? "", "window-share");
  const thread = await seedThread(session.userId, "Window shared", 40);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id, is_public)
     values ($1, $2, $3, true) returning id`,
    [thread.chatId, session.userId, thread.ids.at(-1)],
  );
  const visitor = await browser.newContext();
  const page = await visitor.newPage();
  await page.goto(`/share/${rows[0]?.id}`);
  await expect(page.getByText("Answer 40.")).toBeVisible();
  await expect(page.getByText("Question 1", { exact: true })).toBeAttached();
  await expect(page.getByText(/^Answer \d+\./)).toHaveCount(40);
  await visitor.close();
});
