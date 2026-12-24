import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import {
  database,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * Where the view goes when a message is sent in a long conversation that
 * was opened (not written in this page): the question anchors near the top
 * and its answer grows under it. Nothing may scroll the view back up the
 * thread while the answer arrives.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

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
  "This paragraph is here to make the conversation long enough to scroll. " +
  "It says little, at length, so that every answer is taller than a line. ";

/** A chat of `turns` questions and answers on one branch. */
async function seedLongChat(userId: string, turns: number) {
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, 'A long conversation', 'claude-opus-5-6', 'medium')`,
    [chatId, userId],
  );
  let parent: string | null = null;
  for (let turn = 0; turn < turns; turn++) {
    for (const role of ["user", "assistant"] as const) {
      const id = crypto.randomUUID();
      const text =
        role === "user"
          ? `Question ${turn + 1}`
          : `Answer ${turn + 1}.\n\n${PARAGRAPH.repeat(4)}\n\n${PARAGRAPH.repeat(3)}`;
      await db.query(
        `insert into message (id, chat_id, parent_id, role, parts, status, created_at)
         values ($1, $2, $3, $4, $5, 'completed', now() - make_interval(secs => $6))`,
        [
          id,
          chatId,
          parent,
          role,
          JSON.stringify([{ type: "text", text }]),
          (turns * 2 - turn * 2 - (role === "user" ? 0 : 1)) * 10,
        ],
      );
      parent = id;
    }
  }
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    parent,
    chatId,
  ]);
  return chatId;
}

interface ScrollWatch {
  /** scrollTop at every frame. */
  scrollTops: number[];
  /** Frames where the question had been in view and then was not. */
  framesOutOfView: number;
  /** Whether the question was ever in view (else the count says nothing). */
  seen: boolean;
}

/**
 * From now on, at every frame: the viewport's scrollTop, and whether the
 * question with `text` (once it has been on screen) is still on screen.
 */
async function watchScroll(page: Page, text: string) {
  await page.evaluate((question) => {
    const viewport = document.querySelector<HTMLElement>(
      '[data-slot="message-scroller-viewport"]',
    );
    const watch: ScrollWatch = {
      scrollTops: [],
      framesOutOfView: 0,
      seen: false,
    };
    (window as unknown as { scrollWatch: ScrollWatch }).scrollWatch = watch;
    /** Null while the question is not in the list yet. */
    const inView = (view: HTMLElement): boolean | null => {
      const element = Array.from(
        view.querySelectorAll<HTMLElement>('[data-role="user"]'),
      ).findLast(
        (node) =>
          node.querySelector("[data-quotable]")?.textContent === question,
      );
      if (!element) {
        return null;
      }
      const box = element.getBoundingClientRect();
      const bounds = view.getBoundingClientRect();
      return box.bottom > bounds.top && box.top < bounds.bottom;
    };
    const tick = () => {
      if (viewport) {
        watch.scrollTops.push(viewport.scrollTop);
        const shown = inView(viewport);
        if (shown) {
          watch.seen = true;
        } else if (shown === false && watch.seen) {
          watch.framesOutOfView += 1;
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, text);
}

async function readWatch(page: Page): Promise<ScrollWatch> {
  return page.evaluate(
    () => (window as unknown as { scrollWatch: ScrollWatch }).scrollWatch,
  );
}

test("sending in a long opened chat keeps the new question in view", async ({
  page,
  baseURL,
}) => {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !turnstileFrameNotLoaded(message)
    ) {
      problems.push(message.text());
    }
  });
  const session = await signIn(db, baseURL ?? "", "scroll-anchor");
  await addSessionCookies(page.context(), session);
  const chatId = await seedLongChat(session.userId, 25);

  await page.goto(`/chat/${chatId}`);
  const answers = page.locator('[data-role="assistant"]').filter({
    visible: true,
  });
  await expect(answers.last()).toContainText("Answer 25.");
  await expect(answers.last()).toBeInViewport();
  // Only the recent end of the thread is mounted (`message-window.ts`).
  const answered = await answers.count();
  expect(answered).toBeLessThan(25);

  const text = "One more question";
  const question = page
    .locator('[data-role="user"]')
    .filter({ visible: true, hasText: text });
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill(text);
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await watchScroll(page, text);
  await field.press("Enter");

  // The answer streams in under the question, then ends.
  await expect(answers).toHaveCount(answered + 1);
  await expect(answers.last().locator('[data-slot="markdown"]')).toContainText(
    /\w{4,}/,
    { timeout: 20_000 },
  );
  await expect(answers.last()).not.toHaveAttribute("data-status", "streaming", {
    timeout: 60_000,
  });
  await expect(question).toBeInViewport();
  const sent = await readWatch(page);
  expect(sent.seen).toBe(true);
  expect(sent.framesOutOfView).toBe(0);
  // The view never went back up the thread (sub-pixel settling aside).
  const start = sent.scrollTops[0] ?? 0;
  expect(Math.min(...sent.scrollTops)).toBeGreaterThan(start - 2);

  // Answering again swaps the answer in place: the question stays.
  await watchScroll(page, text);
  await page.getByRole("button", { name: "Regenerate" }).click();
  await expect(answers.last()).toHaveAttribute("data-status", "streaming");
  await expect(answers.last()).not.toHaveAttribute("data-status", "streaming", {
    timeout: 60_000,
  });
  await expect(question).toBeInViewport();
  expect((await readWatch(page)).framesOutOfView).toBe(0);
  expect(problems).toEqual([]);
});
