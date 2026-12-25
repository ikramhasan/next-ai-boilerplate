import {
  type BrowserContext,
  expect,
  type Page,
  type Route,
  test,
} from "@playwright/test";
import type { Client } from "pg";
import { letTimePass } from "./admin-helpers.mts";
import {
  database,
  type Session,
  signIn,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * A hard load of a long chat sends only the window its list opens with
 * (`seedOf`, src/lib/chat-ui/chat-seed.ts); the rest reaches the screen
 * afterwards and joins above it (`useWhole` in chat-area.tsx, `adoption`
 * in chat-session.ts). The replica never keeps the partial copy.
 */

test.setTimeout(180_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

function watchConsole(page: Page, allow: RegExp[] = []) {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (
      (message.type() === "error" || message.type() === "warning") &&
      !turnstileFrameNotLoaded(message) &&
      !allow.some((pattern) => pattern.test(message.text()))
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
  title: string;
  /** Message ids in order: question, answer, question, answer, … */
  ids: string[];
}

/** A chat of `turns` questions and answers on one branch. */
async function seedThread(
  userId: string,
  title: string,
  turns: number,
): Promise<SeededThread> {
  const chatId = crypto.randomUUID();
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  const ids: string[] = [];
  const columns: unknown[][] = [[], [], [], [], []];
  let parent: string | null = null;
  for (let turn = 1; turn <= turns; turn++) {
    const question = crypto.randomUUID();
    const answer = crypto.randomUUID();
    const age = (turns - turn) * 20;
    for (const [id, parentId, role, text, seconds] of [
      [question, parent, "user", `Question ${turn}`, age + 10],
      [
        answer,
        question,
        "assistant",
        `Answer ${turn}.\n\n${PARAGRAPH.repeat(3)}\n\n${PARAGRAPH.repeat(2)}`,
        age + 5,
      ],
    ] as const) {
      columns[0]?.push(id);
      columns[1]?.push(parentId);
      columns[2]?.push(role);
      columns[3]?.push(JSON.stringify([{ type: "text", text }]));
      columns[4]?.push(seconds);
    }
    ids.push(question, answer);
    parent = answer;
  }
  await db.query(
    `insert into message (id, chat_id, parent_id, role, parts, status, created_at)
     select id, $1, parent_id, role, parts::jsonb, 'completed',
            now() - make_interval(secs => age)
       from unnest($2::uuid[], $3::uuid[], $4::text[], $5::text[], $6::int[])
         as m(id, parent_id, role, parts, age)`,
    [chatId, ...columns],
  );
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    parent,
    chatId,
  ]);
  return { chatId, title, ids };
}

const viewport = (page: Page) =>
  page
    .locator('[data-slot="message-scroller-viewport"]')
    .filter({ visible: true });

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

const sidebar = (page: Page) =>
  page.getByRole("navigation", { name: "Conversations" });

/** Holds every `GET /api/chats/<id>` until released. */
async function holdBody(page: Page, chatId: string) {
  const held: Route[] = [];
  let holding = true;
  await page.route(`**/api/chats/${chatId}`, async (route) => {
    if (holding) {
      held.push(route);
    } else {
      await route.continue();
    }
  });
  return {
    count: () => held.length,
    release: async () => {
      holding = false;
      for (const route of held.splice(0)) {
        await route.continue();
      }
    },
  };
}

/**
 * Scrolls up by the wheel until messages from before the page's window
 * are mounted and in view, then goes the rest of the way with Home (one
 * turn a frame would take a minute over 300 turns).
 */
async function scrollToFirst(page: Page, thread: SeededThread) {
  const box = await viewport(page).boundingBox();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  const earlier = page
    .locator(`[data-message-id="${thread.ids.at(-30)}"]`)
    .filter({ visible: true });
  await expect(async () => {
    await page.mouse.wheel(0, -2000);
    await expect(earlier).toBeAttached({ timeout: 300 });
  }).toPass({ timeout: 60_000, intervals: [0] });
  await earlier.scrollIntoViewIfNeeded();
  await expect(earlier).toBeInViewport();
  await viewport(page).focus();
  await page.keyboard.press("Home");
  await expect(
    page
      .locator(`[data-message-id="${thread.ids[0]}"]`)
      .filter({ visible: true }),
  ).toBeInViewport({ timeout: 60_000 });
}

/** The chat's body as the replica keeps it on disk (undefined: none). */
function storedBody(page: Page, userId: string, chatId: string) {
  return page.evaluate(
    ({ userId, chatId }) =>
      new Promise<{ ids: string[] } | undefined>((resolve, reject) => {
        const open = indexedDB.open(`replica-${userId}`);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const read = open.result
            .transaction("bodies")
            .objectStore("bodies")
            .get(chatId);
          read.onerror = () => reject(read.error);
          read.onsuccess = () => {
            const stored = read.result as
              | { body: { messages: { id: string }[] } }
              | undefined;
            open.result.close();
            resolve(
              stored
                ? { ids: stored.body.messages.map((message) => message.id) }
                : undefined,
            );
          };
        };
      }),
    { userId, chatId },
  );
}

async function documentSize(page: Page, chatId: string) {
  const response = await page.request.get(`/chat/${chatId}`);
  expect(response.ok()).toBe(true);
  return (await response.body()).length;
}

test("the page's HTML does not grow with the conversation", async ({
  page,
  baseURL,
}) => {
  const session = await signIn(db, baseURL ?? "", "seed-size");
  await addSessionCookies(page.context(), session);
  const short = await seedThread(session.userId, "Thirty turns", 30);
  const long = await seedThread(session.userId, "Three hundred turns", 300);
  const shortSize = await documentSize(page, short.chatId);
  const longSize = await documentSize(page, long.chatId);
  // Ten times the messages, no bigger a page (the short one is sent whole).
  expect(longSize).toBeLessThan(shortSize * 1.1);
});

test("a long chat shows its end at once, and the rest joins above it", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-scroll");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded scroll", 150);

  const body = await holdBody(page, thread.chatId);
  await page.goto(`/chat/${thread.chatId}`);
  const last = page
    .locator(`[data-message-id="${thread.ids.at(-1)}"]`)
    .filter({ visible: true });
  await expect(last).toBeInViewport();
  const opened = await mountedIds(page);
  expect(opened).toEqual(thread.ids.slice(-opened.length));
  expect(opened.length).toBeLessThan(20);

  // The rest is asked for (once idle) and has not arrived: the view stays.
  await expect.poll(() => body.count()).toBeGreaterThan(0);
  const top = await viewport(page).evaluate((element) => element.scrollTop);
  await body.release();
  await letTimePass(page, 1000);
  expect(await mountedIds(page)).toEqual(opened);
  expect(
    await viewport(page).evaluate((element) => element.scrollTop),
  ).toBeCloseTo(top, 0);
  await expect(last).toBeInViewport();

  // Everything is reachable above, in order.
  await scrollToFirst(page, thread);
  expect(await mountedIds(page)).toEqual(thread.ids);
  expect(problems).toEqual([]);
});

test("scrolling to the top before the rest arrived extends once it does", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-early-top");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded early top", 150);

  const body = await holdBody(page, thread.chatId);
  await page.goto(`/chat/${thread.chatId}`);
  await expect(
    page.locator(`[data-message-id="${thread.ids.at(-1)}"]`).filter({
      visible: true,
    }),
  ).toBeInViewport();
  const opened = await mountedIds(page);
  await viewport(page).evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect.poll(() => body.count()).toBeGreaterThan(0);
  // At the top of what is here: nothing more, no error, the end stays.
  await letTimePass(page, 500);
  expect(await mountedIds(page)).toEqual(opened);
  await body.release();
  await expect
    .poll(async () => (await mountedIds(page)).length)
    .toBeGreaterThan(opened.length);
  await scrollToFirst(page, thread);
  expect(await mountedIds(page)).toEqual(thread.ids);
  expect(problems).toEqual([]);
});

test("a message sent before the rest arrived is answered and kept in order", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-send");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded send", 150);

  const body = await holdBody(page, thread.chatId);
  await page.goto(`/chat/${thread.chatId}`);
  const text = "Sent before the rest";
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill(text);
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await field.press("Enter");
  const answers = page
    .locator('[data-role="assistant"]')
    .filter({ visible: true });
  const question = page
    .locator('[data-role="user"]')
    .filter({ visible: true, hasText: text });
  await expect(question).toBeVisible();
  await expect(answers.last()).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });
  // Nothing partial went into the replica meanwhile (the checkpoint of a
  // sent message included).
  const meanwhile = await storedBody(page, session.userId, thread.chatId);
  expect(meanwhile).toBeUndefined();

  await body.release();
  await scrollToFirst(page, thread);
  const ids = await mountedIds(page);
  expect(ids.slice(0, thread.ids.length)).toEqual(thread.ids);
  expect(ids).toHaveLength(thread.ids.length + 2);
  await expect(
    page.locator(`[data-message-id="${ids.at(-2)}"]`).filter({ visible: true }),
  ).toContainText(text);
  // The replica holds the whole conversation, the new turn included.
  await expect
    .poll(
      async () =>
        (await storedBody(page, session.userId, thread.chatId))?.ids.length,
    )
    .toBe(thread.ids.length + 2);
  expect(problems).toEqual([]);
});

test("editing the first message here before the rest arrived keeps the chat whole", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-edit");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded edit", 150);

  const body = await holdBody(page, thread.chatId);
  await page.goto(`/chat/${thread.chatId}`);
  const [head = ""] = await mountedIds(page);
  const at = thread.ids.indexOf(head);
  expect(at).toBeGreaterThan(0);
  const question = page
    .locator(`[data-message-id="${head}"]`)
    .filter({ visible: true });
  const field = page.getByRole("textbox", { name: "Edit message" });
  await expect
    .poll(async () => {
      // Again until the page has hydrated.
      if ((await field.count()) === 0) {
        await question
          .getByRole("button", { name: "Edit", exact: true })
          .click();
      }
      return field.count();
    })
    .toBe(1);
  await field.fill("Edited before the rest");
  await field.press("Enter");
  const answers = page
    .locator('[data-role="assistant"]')
    .filter({ visible: true });
  await expect(answers).toHaveCount(1);
  await expect(answers).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });
  // The end of the conversation was never kept as all of it.
  expect(await storedBody(page, session.userId, thread.chatId)).toBeUndefined();

  await body.release();
  await scrollToFirst(page, thread);
  const ids = await mountedIds(page);
  expect(ids.slice(0, at)).toEqual(thread.ids.slice(0, at));
  expect(ids).toHaveLength(at + 2);
  expect(ids).not.toContain(head);

  // Editing the page's own first message once the rest is in: the view
  // goes to the new version, never to a question that joined above.
  const last = page.locator('[data-role="user"]').filter({ visible: true });
  await last.last().getByRole("button", { name: "Edit", exact: true }).click();
  await field.fill("Edited again");
  await field.press("Enter");
  await expect(last.last()).toContainText("Edited again");
  await expect(answers.last()).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });
  await expect(last.last()).toBeInViewport();
  await expect
    .poll(
      async () =>
        (await storedBody(page, session.userId, thread.chatId))?.ids.length,
    )
    .toBe(at + 2);
  expect(problems).toEqual([]);
});

test("with the rest failing, the chat works and recovers", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page, [/Failed to load resource/]);
  const session = await signIn(db, baseURL ?? "", "seed-fail");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded failing", 150);

  let failing = true;
  let failures = 0;
  await page.route(`**/api/chats/${thread.chatId}`, async (route) => {
    if (failing) {
      failures += 1;
      await route.fulfill({ status: 503, body: "" });
    } else {
      await route.continue();
    }
  });
  await page.goto(`/chat/${thread.chatId}`);
  await expect.poll(() => failures).toBeGreaterThan(0);
  const opened = await mountedIds(page);
  await viewport(page).evaluate((element) => {
    element.scrollTop = 0;
  });
  await letTimePass(page, 500);
  expect(await mountedIds(page)).toEqual(opened);
  // No error shown (Next.js's route announcer is an alert of its own).
  await expect(
    page.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toHaveCount(0);

  // Still a working chat.
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill("Still answering");
  await field.press("Enter");
  const answers = page
    .locator('[data-role="assistant"]')
    .filter({ visible: true });
  await expect(answers.last()).toHaveAttribute("data-status", "completed", {
    timeout: 60_000,
  });

  // Back: the next try (backing off, or the browser coming online) brings
  // the rest.
  failing = false;
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await scrollToFirst(page, thread);
  const ids = await mountedIds(page);
  expect(ids.slice(0, thread.ids.length)).toEqual(thread.ids);
  expect(ids).toHaveLength(thread.ids.length + 2);
  expect(problems).toEqual([]);
});

test("the replica keeps the whole chat, never the page's part of it", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-offline");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded offline", 150);
  const other = await seedThread(session.userId, "Seeded other", 2);

  // A hard load of the long chat: the rest arrives and is kept.
  await page.goto(`/chat/${thread.chatId}`, { waitUntil: "networkidle" });
  await expect
    .poll(
      async () =>
        (await storedBody(page, session.userId, thread.chatId))?.ids.length,
    )
    .toBe(thread.ids.length);

  // Loaded again on another chat (the long one's screen and session are
  // gone), then offline: the long chat opens from the device, all of it.
  await page.goto(`/chat/${other.chatId}`, { waitUntil: "networkidle" });
  await page.context().setOffline(true);
  await sidebar(page).getByRole("link", { name: thread.title }).click();
  await expect(
    page.locator(`[data-message-id="${thread.ids.at(-1)}"]`).filter({
      visible: true,
    }),
  ).toBeInViewport();
  await viewport(page).focus();
  await page.keyboard.press("Home");
  await expect(
    page
      .locator(`[data-message-id="${thread.ids[0]}"]`)
      .filter({ visible: true }),
  ).toBeInViewport();
  expect(await mountedIds(page)).toEqual(thread.ids);
  await page.context().setOffline(false);
  // The dialogs' code is fetched ahead once the page is idle, which can fall
  // after it went offline: the browser reports the failed requests.
  expect(
    problems.filter((text) => !text.includes("ERR_INTERNET_DISCONNECTED")),
  ).toEqual([]);
});

test("an early message opens from a link, and from search before the rest arrived", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signIn(db, baseURL ?? "", "seed-focus");
  await addSessionCookies(page.context(), session);
  const thread = await seedThread(session.userId, "Seeded focus", 150);
  const early = thread.ids[41] ?? "";
  const target = page
    .locator(`[data-message-id="${early}"]`)
    .filter({ visible: true });

  // Loaded at its end on a new device, the rest held back: a search
  // result among the messages not here yet is shown once they are.
  const body = await holdBody(page, thread.chatId);
  await page.goto(`/chat/${thread.chatId}`);
  await expect(
    page.locator(`[data-message-id="${thread.ids.at(-1)}"]`).filter({
      visible: true,
    }),
  ).toBeInViewport();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search chats…").fill("Answer 21.");
  const result = page.getByRole("option", { name: /Seeded focus/ });
  await expect(result).toContainText("Answer 21.");
  await page.keyboard.press("Enter");
  await expect.poll(() => body.count()).toBeGreaterThan(0);
  await body.release();
  await expect(target).toBeInViewport();
  await expect(target).toHaveAttribute("data-search-focus");

  // A link to it: the page sends the window from its turn.
  await page.goto(`/chat/${thread.chatId}?m=${early}`);
  await expect(target).toBeInViewport();
  await expect(page).toHaveURL(new RegExp(`/chat/${thread.chatId}$`));

  expect(problems).toEqual([]);
});

/**
 * In the page, before anything loads: remembers each message viewport
 * parsed from the server's streamed HTML (`window.served`), so a test can
 * tell a hydrated conversation from one rendered on the client.
 */
function markServedViewports() {
  const served = new WeakSet<Element>();
  (window as unknown as { served: WeakSet<Element> }).served = served;
  const mark = (node: Node) => {
    if (!(node instanceof Element)) {
      return;
    }
    for (const element of [node, ...node.querySelectorAll("[data-slot]")]) {
      if (
        element.matches('[data-slot="message-scroller-viewport"]') &&
        element.closest('div[hidden][id^="S:"]')
      ) {
        served.add(element);
      }
    }
  };
  new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(mark);
    }
  }).observe(document, { childList: true, subtree: true });
}

for (const [label, size] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`a warm reload hydrates the server's conversation (${label})`, async ({
    page,
    baseURL,
  }) => {
    // Something that changes while the conversation is still streaming in
    // (a context value: the sidebar's phone flag, the credit offer) made
    // React render it on the client and throw the server's HTML away.
    const problems = watchConsole(page);
    await page.setViewportSize(size);
    const session = await signIn(db, baseURL ?? "", `seed-hydrate-${label}`);
    await addSessionCookies(page.context(), session);
    const thread = await seedThread(session.userId, "Seeded hydrate", 150);
    await page.addInitScript(markServedViewports);
    for (let round = 0; round < 3; round++) {
      await page.goto(`/chat/${thread.chatId}`, { waitUntil: "networkidle" });
      await expect(
        page.locator(`[data-message-id="${thread.ids.at(-1)}"]`).filter({
          visible: true,
        }),
      ).toBeInViewport();
      const fromServer = await viewport(page).evaluate((element) =>
        (window as unknown as { served: WeakSet<Element> }).served.has(element),
      );
      expect(fromServer).toBe(true);
    }
    expect(problems).toEqual([]);
  });
}
