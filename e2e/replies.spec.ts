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
 * Replying to passages (reply-layer.tsx, use-replies.ts): select words,
 * reply beside them, send at once or add to the message; what is sent is
 * plain Markdown with `> ` quotes.
 */

test.setTimeout(120_000);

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

const FIRST = "An erased cell reads as a one.";
const SECOND = "Deleted data often just sits there.";

/** Until React runs the page: Send lights up once there is a text. */
async function hydrated(page: Page) {
  const send = page.getByRole("button", { name: "Send message" });
  await expect(async () => {
    await composer(page).fill("typed");
    await expect(send).toBeEnabled({ timeout: 500 });
  }).toPass();
  await composer(page).fill("");
}

/** A chat of `turns` short turns, its first answer holding the passages. */
async function openChat(page: Page, baseURL: string | undefined, turns = 1) {
  const session = await signIn(db, baseURL ?? "", "replies");
  await addSessionCookies(page.context(), session);
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, 'Replies', 'claude-opus-5-6', 'medium')`,
    [chatId, session.userId],
  );
  let parent: string | null = null;
  for (let turn = 0; turn < turns; turn++) {
    const filler = "Filler text for a tall answer. ".repeat(60);
    for (const [role, text] of [
      ["user", `Question ${turn + 1}`],
      [
        "assistant",
        turn === 0
          ? `${FIRST} So a blank drive is all ones.\n\n- ${SECOND}\n- Last item.`
          : `${filler}\n\n${filler}`,
      ],
    ]) {
      const id = crypto.randomUUID();
      await db.query(
        `insert into message (id, chat_id, parent_id, role, parts, status, created_at)
         values ($1, $2, $3, $4, $5, 'completed', now() - make_interval(secs => $6))`,
        [
          id,
          chatId,
          parent,
          role,
          JSON.stringify([{ type: "text", text }]),
          (turns - turn) * 20 - (role === "user" ? 0 : 5),
        ],
      );
      parent = id;
    }
  }
  await db.query("update chat set selected_leaf_id = $2 where id = $1", [
    chatId,
    parent,
  ]);
  await page.goto(`/chat/${chatId}`);
  await hydrated(page);
  return chatId;
}

/** Where `words` are on screen. */
async function boxOf(page: Page, words: string) {
  const box = await page.evaluate((wanted) => {
    const view = [
      ...document.querySelectorAll('[data-slot="message-scroller-viewport"]'),
    ].find((element) => element.checkVisibility());
    const walker = document.createTreeWalker(
      view ?? document.body,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const index = node.data.indexOf(wanted);
      if (index >= 0) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + wanted.length);
        const { left, right, top, height } = range.getBoundingClientRect();
        return { left, right, y: top + height / 2 };
      }
    }
    return null;
  }, words);
  if (!box) {
    throw new Error(`"${words}" is not on screen`);
  }
  return box;
}

/** Select `words` by dragging over them, like a reader. */
async function select(page: Page, words: string) {
  const { left, right, y } = await boxOf(page, words);
  await page.mouse.move(left + 0.5, y);
  await page.mouse.down();
  await page.mouse.move((left + right) / 2, y, { steps: 3 });
  await page.mouse.move(right - 0.5, y, { steps: 3 });
  await page.mouse.up();
}

const replyButton = (page: Page) =>
  page.getByRole("button", { name: "Reply", exact: true });
const field = (page: Page) =>
  page.getByRole("textbox", { name: "Reply", exact: true });
const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const chips = (page: Page) =>
  page
    .getByRole("list", { name: "Replies", exact: true })
    .getByRole("listitem");
const lastQuestion = (page: Page) =>
  page.locator('[data-role="user"]').filter({ visible: true }).last();

function highlights(page: Page) {
  return page.evaluate(() =>
    ["chat-passage", "chat-passage-active"].flatMap((name) =>
      [...(CSS.highlights.get(name) ?? [])].map(String),
    ),
  );
}

async function storedQuestion(chatId: string, count: number) {
  let text = "";
  await expect(async () => {
    const { rows } = await db.query<{ parts: { text?: string }[] }>(
      "select parts from message where chat_id = $1 and role = 'user' order by created_at",
      [chatId],
    );
    expect(rows).toHaveLength(count);
    text =
      rows
        .at(-1)
        ?.parts.map((part) => part.text ?? "")
        .join("") ?? "";
  }).toPass();
  return text;
}

test("add replies to passages, then send them with the message", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const chatId = await openChat(page, baseURL);

  await select(page, FIRST);
  await replyButton(page).click();
  await expect(field(page)).toBeFocused();
  await field(page).fill("Why one?");
  await page.getByRole("button", { name: "Add to message" }).click();
  await expect(composer(page)).toBeFocused();
  await expect(chips(page)).toHaveText(["Why one?"]);
  await expect.poll(() => highlights(page)).toEqual([FIRST]);

  // Clicking elsewhere keeps what was written.
  await select(page, SECOND);
  await replyButton(page).click();
  await field(page).fill("Recoverable?");
  await composer(page).click();
  await expect(chips(page)).toHaveText(["Why one?", "Recoverable?"]);

  // They survive a reload, highlights included.
  await page.reload();
  await hydrated(page);
  await expect(chips(page)).toHaveCount(2);
  await expect.poll(() => highlights(page)).toEqual([FIRST, SECOND]);

  // Pointing at a highlight shows its reply; leaving hides it.
  const { left, y } = await boxOf(page, FIRST);
  await page.mouse.move(left + 30, y);
  await expect(field(page)).toHaveValue("Why one?");
  await expect(field(page)).not.toBeFocused();
  // The pointer can go onto the popup and use it.
  const popup = await field(page).boundingBox();
  if (!popup) {
    throw new Error("The reply has no box");
  }
  await page.mouse.move(popup.x + 40, popup.y + popup.height / 2, {
    steps: 8,
  });
  await letTimePass(page, 700);
  await expect(field(page)).toHaveValue("Why one?");
  await page.getByRole("button", { name: "Delete reply" }).hover();
  await letTimePass(page, 700);
  await expect(
    page.getByRole("button", { name: "Delete reply" }),
  ).toBeVisible();
  await page.mouse.move(5, 400, { steps: 8 });
  await expect(field(page)).toHaveCount(0);

  // A click opens it for editing.
  await page.mouse.click(left + 30, y);
  await expect(field(page)).toBeFocused();
  await field(page).fill("Why a one?");
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveText(["Why a one?", "Recoverable?"]);

  await composer(page).fill("Keep it short.");
  await composer(page).press("Enter");
  await expect(chips(page)).toHaveCount(0);
  await expect(lastQuestion(page).locator("blockquote")).toHaveText([
    FIRST,
    SECOND,
  ]);
  await expect(lastQuestion(page)).toContainText("Keep it short.");
  await expect.poll(() => highlights(page)).toEqual([]);
  expect(await storedQuestion(chatId, 2)).toBe(
    `> ${FIRST}\n\nWhy a one?\n\n> ${SECOND}\n\nRecoverable?\n\nKeep it short.`,
  );
  expect(problems).toEqual([]);
});

test("send a reply from beside the passage; the composer's text stays", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const chatId = await openChat(page, baseURL);
  await composer(page).fill("Half a thought");

  await select(page, FIRST);
  await replyButton(page).click();
  // Escape drops a reply that was never added.
  await field(page).fill("Never mind");
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveCount(0);
  await expect(chips(page)).toHaveCount(0);

  await select(page, FIRST);
  await replyButton(page).click();
  await field(page).fill("Why one?");
  await page.keyboard.press("Enter");
  await expect(lastQuestion(page).locator("blockquote")).toHaveText(FIRST);
  await expect(composer(page)).toHaveValue("Half a thought");
  expect(await storedQuestion(chatId, 2)).toBe(`> ${FIRST}\n\nWhy one?`);
  expect(problems).toEqual([]);
});

test("a selection across messages offers nothing; removing a reply clears it", async ({
  page,
  baseURL,
}) => {
  await openChat(page, baseURL);
  const from = await boxOf(page, "Question 1");
  const to = await boxOf(page, FIRST);
  await page.mouse.move(from.left + 1, from.y);
  await page.mouse.down();
  await page.mouse.move(to.right - 1, to.y, { steps: 5 });
  await page.mouse.up();
  await letTimePass(page, 500);
  await expect(replyButton(page)).toHaveCount(0);

  // The user's own words can be quoted too. (Pressing on selected text
  // would drag it: the selection goes first.)
  await composer(page).click();
  await select(page, "Question 1");
  await replyButton(page).click();
  await field(page).fill("I meant this");
  await page.getByRole("button", { name: "Add to message" }).click();
  await expect.poll(() => highlights(page)).toEqual(["Question 1"]);
  await page
    .getByRole("button", { name: "Remove reply: I meant this" })
    .click();
  await expect(chips(page)).toHaveCount(0);
  await expect.poll(() => highlights(page)).toEqual([]);
});

test("a reply opened from the composer brings its passage back", async ({
  page,
  baseURL,
}) => {
  await openChat(page, baseURL, 14);
  // Up to the first answer, reply, and back to the end after a reload: the
  // passage is far above, and not mounted.
  const list = page.getByRole("region", { name: "Conversation" });
  await list.focus();
  await page.keyboard.press("Home");
  await expect(page.getByText(FIRST)).toBeInViewport();
  await select(page, FIRST);
  await replyButton(page).click();
  await field(page).fill("Why one?");
  await page.getByRole("button", { name: "Add to message" }).click();
  await page.reload();
  await hydrated(page);
  await expect(page.getByText(FIRST)).not.toBeInViewport();

  await chips(page)
    .getByRole("button", { name: "Why one?", exact: true })
    .click();
  await expect(page.getByText(FIRST)).toBeInViewport();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue("Why one?");
  // Beside its passage, which was mounted only now.
  await expect(async () => {
    const passage = await boxOf(page, FIRST);
    const box = await field(page).boundingBox();
    expect(Math.abs((box?.y ?? 0) - passage.y)).toBeLessThan(90);
  }).toPass();
});

test("editing a queued reply keeps what is in the composer", async ({
  page,
  baseURL,
}) => {
  await openChat(page, baseURL);
  await composer(page).fill("Take your time mock:slow");
  await composer(page).press("Enter");
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  await composer(page).fill("Half a thought");
  // The question just sent moved the view; the answer above has the words.
  await page.getByText(FIRST).scrollIntoViewIfNeeded();
  await select(page, FIRST);
  await replyButton(page).click();
  await field(page).fill("Why one?");
  await page.keyboard.press("Enter");
  const queue = page.getByRole("list").filter({ hasText: "Why one?" });
  await expect(queue).not.toContainText(FIRST);
  await queue.hover();
  await page.getByRole("button", { name: "Edit queued message" }).click();
  await expect(composer(page)).toHaveValue(
    `> ${FIRST}\n\nWhy one?\n\nHalf a thought`,
  );
});

test("a typed answer to a question is the answer; replies keep waiting", async ({
  page,
  baseURL,
}) => {
  await openChat(page, baseURL);
  await select(page, FIRST);
  await replyButton(page).click();
  await field(page).fill("Why one?");
  await page.getByRole("button", { name: "Add to message" }).click();
  await composer(page).fill("mock:question");
  await composer(page).press("Enter");
  const form = page.getByRole("form", { name: "Questions from the assistant" });
  await expect(form).toContainText("Who is the page for?");

  await page.getByText("Last item.").scrollIntoViewIfNeeded();
  await select(page, "Last item.");
  await replyButton(page).click();
  await field(page).fill("Later");
  await page.getByRole("button", { name: "Add to message" }).click();
  await composer(page).fill("Product managers");
  await composer(page).press("Enter");
  await expect(form).toContainText("When do you need it?");
  await expect(chips(page)).toHaveText(["Later"]);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the field takes the composer's place", async ({ page, baseURL }) => {
    const chatId = await openChat(page, baseURL);
    await select(page, FIRST);
    await replyButton(page).tap();
    const dock = page.getByRole("region", { name: "Reply" });
    await expect(dock).toContainText(FIRST);
    await expect(composer(page)).toBeHidden();
    await expect(field(page)).toBeFocused();
    await field(page).fill("Why one?");
    await dock.getByRole("button", { name: "Add to message" }).tap();
    await expect(composer(page)).toBeVisible();
    await expect(chips(page)).toHaveText(["Why one?"]);

    // Tapping the highlight opens it again; send from there.
    const { left, y } = await boxOf(page, FIRST);
    await page.touchscreen.tap(left + 30, y);
    await expect(field(page)).toHaveValue("Why one?");
    await dock.getByRole("button", { name: "Send replies" }).tap();
    await expect(lastQuestion(page).locator("blockquote")).toHaveText(FIRST);
    expect(await storedQuestion(chatId, 2)).toBe(`> ${FIRST}\n\nWhy one?`);
  });
});
