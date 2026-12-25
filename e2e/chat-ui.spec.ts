import { readFile } from "node:fs/promises";
import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import type { Client } from "pg";
import sharp from "sharp";
import { MAX_STEPS_PER_RUN } from "../src/lib/ai/limits.ts";
import { letTimePass } from "./admin-helpers.mts";
import {
  database,
  type Session,
  signIn,
  signUp,
  turnstileFrameNotLoaded,
} from "./chat-helpers.mts";

/*
 * The chat UI in a real browser against the production build, with the mock
 * model (AI_MOCK=true). Each test signs up its own user; most sign in by
 * cookie, the first through the form. Pages Next keeps alive stay in the
 * DOM hidden, so element lookups here are by role or filtered to visible.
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

async function signedIn(
  page: Page,
  baseURL: string | undefined,
  label: string,
) {
  const session = await signIn(db, baseURL ?? "", label);
  await addSessionCookies(page.context(), session);
  return session;
}

/**
 * `goto` options for a page whose file input is used at once: wait for the
 * network to settle (scripts loaded, React's handlers attached), or files
 * set before hydration are dropped.
 */
const HYDRATED = { waitUntil: "networkidle" } as const;

const composer = (page: Page) => page.getByRole("textbox", { name: "Message" });
const assistant = (page: Page) =>
  page.locator('[data-role="assistant"]').filter({ visible: true });
const user = (page: Page) =>
  page.locator('[data-role="user"]').filter({ visible: true });
/** What a message says, without its action row. */
const words = (message: Locator) => message.locator("[data-quotable]");
const sidebarChats = (page: Page) =>
  page.getByRole("navigation", { name: "Conversations" }).getByRole("link");

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  // Send lights up once React holds the text: a key pressed before the page
  // has hydrated reaches no handler.
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  // On a touch keyboard Return makes a new line; the button sends.
  if (page.viewportSize()?.width && (page.viewportSize()?.width ?? 0) < 600) {
    await page.getByRole("button", { name: "Send message" }).click();
  } else {
    await composer(page).press("Enter");
  }
}

async function startChat(page: Page, text: string) {
  await page.goto("/");
  await send(page, text);
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
}

/** Wait for the latest answer to end (any status but streaming). */
async function answered(page: Page, timeout = 60_000) {
  await expect(assistant(page).last()).not.toHaveAttribute(
    "data-status",
    "streaming",
    { timeout },
  );
}

test("messages say how long ago they were sent", async ({ page, baseURL }) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "sent-at");
  await startChat(page, "When was this?");
  await answered(page);
  const times = page.locator("time").filter({ visible: true });
  await expect(times).toHaveText(["just now", "just now"]);

  // Two hours later, on a page rendered by the server.
  await page.clock.install({ time: Date.now() + 2 * 60 * 60 * 1000 });
  await page.reload();
  await expect(times).toHaveText(["2 hours ago", "2 hours ago"]);
  expect(problems).toEqual([]);
});

test("the user's own message has a copy button", async ({ page, baseURL }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await signedIn(page, baseURL, "copy-own");
  await startChat(page, "Copy these words");
  await user(page).getByRole("button", { name: "Copy" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Copy these words");
});

test("sign in, send a first message, and see the chat get its title", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const { email, password } = await signUp(db, baseURL ?? "", "first");
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await expect(page.locator('[name="cf-turnstile-response"]')).toHaveValue(
    /.+/,
    { timeout: 20_000 },
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);

  await expect(
    page.getByRole("heading", { name: /What's on your mind/ }),
  ).toBeVisible();
  // Mark the field: if the page remounted on the URL change, the mark goes.
  // Only once hydrated (the page shows from its HTML first): an attribute
  // React did not render is a hydration warning.
  await composer(page).fill("Hello there");
  await expect(
    page.getByRole("button", { name: "Send message" }),
  ).toBeEnabled();
  await composer(page).evaluate((element) => {
    element.dataset.mark = "kept";
  });
  await send(page, "Hello there");
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await expect(words(user(page))).toHaveText("Hello there");
  await expect(composer(page)).toHaveAttribute("data-mark", "kept");
  await answered(page);
  await expect(assistant(page)).toHaveCount(1);
  // The title arrives in the sidebar (and the header) without a reload.
  await expect(sidebarChats(page).first()).toHaveText("Hello there", {
    timeout: 20_000,
  });
  await expect(composer(page)).toHaveAttribute("data-mark", "kept");
  expect(problems).toEqual([]);
});

test("reloading the moment a new chat gets its address finds the chat", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "early-reload");
  await page.goto("/");
  await send(page, "Reload me right away mock:slow");
  // The address changes once the server has saved the chat; reload then.
  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]{36}$/);
  await page.reload();
  await expect(words(user(page))).toHaveText("Reload me right away mock:slow");
  await expect(
    page.getByRole("heading", { name: "This chat doesn't exist" }),
  ).toHaveCount(0);
  await answered(page, 90_000);
});

test("reloading mid-answer continues it, with no duplicate message", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "reload");
  await startChat(page, "Tell me a story mock:slow");
  // Answer text (not just the thinking row) is on screen.
  await expect(
    assistant(page).last().locator('[data-slot="markdown"]'),
  ).toContainText(/\w{4,}/, { timeout: 20_000 });
  const before = ((await assistant(page).last().textContent()) ?? "").length;
  await page.reload();
  await expect
    .poll(
      async () => ((await assistant(page).last().textContent()) ?? "").length,
      {
        timeout: 20_000,
      },
    )
    .toBeGreaterThan(before);
  await answered(page, 90_000);
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "completed",
  );
  await expect(user(page)).toHaveCount(1);
  await expect(assistant(page)).toHaveCount(1);
});

test("stop keeps the partial answer with a notice", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "stop");
  await startChat(page, "A long one mock:slow");
  // Answer text (not just the thinking row) is on screen.
  await expect(
    assistant(page).last().locator('[data-slot="markdown"]'),
  ).toContainText(/\w{4,}/, { timeout: 20_000 });
  await page.getByRole("button", { name: "Stop" }).click();
  await answered(page);
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "stopped",
  );
  await expect(
    page.getByText("You stopped this response.").filter({ visible: true }),
  ).toBeVisible();
});

test("an answer cut short says so and continues, keeping the draft", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "cut-short");
  await startChat(page, "An essay mock:max-tokens");
  await answered(page);
  // On the composer while it is the latest answer, not said twice.
  const tray = page
    .locator('[data-slot="composer-tray"]')
    .filter({ visible: true });
  const notice = assistant(page).locator('[data-notice="length"]');
  await expect(tray).toContainText("This answer reached its length limit.");
  await expect(notice).toHaveCount(0);
  await composer(page).fill("Half a thought");
  await tray.getByRole("button", { name: "Continue" }).click();
  await expect(words(user(page).last())).toHaveText("Continue");
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);
  await expect(composer(page)).toHaveValue("Half a thought");
  // The conversation went on: the message keeps the reason.
  await expect(tray).toHaveCount(0);
  await expect(notice).toHaveText("This answer reached its length limit.");
});

test("an answer that goes silent ends with an error and a retry", async ({
  page,
  baseURL,
}) => {
  // The real timeout (RUN_TIMEOUTS.chunkMs), two minutes of silence.
  test.setTimeout(240_000);
  await signedIn(page, baseURL, "stall");
  await startChat(page, "Hello mock:stall");
  await answered(page, 180_000);
  await expect(assistant(page).last()).toHaveAttribute("data-status", "failed");
  await expect(
    assistant(page).getByRole("button", { name: "Try again" }),
  ).toBeVisible();
});

test("a run that reaches the step limit says it paused", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "step-limit");
  await startChat(page, "Never done mock:endless");
  await answered(page, 100_000);
  await expect(assistant(page).last()).toContainText(
    `Used ${MAX_STEPS_PER_RUN} tools`,
  );
  await expect(
    page.locator('[data-slot="composer-tray"]').filter({ visible: true }),
  ).toContainText("Paused before the answer was finished.");
});

test("regenerate, then switch between the versions", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "branch");
  await startChat(page, "Say hi");
  await answered(page);
  await page.getByRole("button", { name: "Regenerate" }).click();
  await answered(page);
  const versions = page.getByRole("group", { name: "Response version" });
  await expect(versions).toContainText("2/2", { timeout: 15_000 });
  await versions.getByRole("button", { name: "Previous version" }).click();
  await expect(versions).toContainText("1/2");
  await versions.getByRole("button", { name: "Next version" }).click();
  await expect(versions).toContainText("2/2");
  await expect(assistant(page)).toHaveCount(1);
});

test("edit a sent message, then switch between its versions", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "edit");
  await startChat(page, "First question");
  await answered(page);
  await send(page, "Second question");
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);

  const second = user(page).last();
  const field = await edit(page, second);
  await expect(field).toHaveValue("Second question");
  // Unchanged text is not sent; Escape leaves the message as it was.
  await expect(
    page.getByRole("button", { name: "Send", exact: true }),
  ).toBeDisabled();
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(words(second)).toHaveText("Second question");

  await edit(page, second);
  await field.fill("Second question, edited mock:markdown");
  await field.press("Enter");
  await answered(page);
  const versions = page.getByRole("group", { name: "Message version" });
  await expect(versions).toContainText("2/2", { timeout: 15_000 });
  await expect(user(page).last()).toContainText("edited");
  await expect(
    assistant(page)
      .last()
      .getByRole("heading", { name: "Comparing the options" }),
  ).toBeVisible();

  // The first version and its answer are still there.
  await versions.getByRole("button", { name: "Previous version" }).click();
  await expect(versions).toContainText("1/2");
  await expect(words(user(page).last())).toHaveText("Second question");
  await expect(assistant(page)).toHaveCount(2);
  await expect(
    assistant(page)
      .last()
      .getByRole("heading", { name: "Comparing the options" }),
  ).toHaveCount(0);

  // The choice is kept on the server.
  await page.reload();
  await expect(
    page.getByRole("group", { name: "Message version" }),
  ).toContainText("1/2");
});

/** Where a message sits in the conversation's viewport, in whole pixels. */
function topOf(message: Locator) {
  return message.evaluate((row) => {
    const viewport = row.closest('[data-slot="message-scroller-viewport"]');
    return Math.round(
      row.getBoundingClientRect().top -
        (viewport?.getBoundingClientRect().top ?? Number.NaN),
    );
  });
}

/** Open a sent message's editor. */
async function edit(page: Page, message: Locator) {
  await message.getByRole("button", { name: "Edit", exact: true }).click();
  return page.getByRole("textbox", { name: "Edit message" });
}

test("switching versions keeps the message where it was", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "edit-scroll");
  await startChat(page, "First question mock:long");
  await answered(page);
  await send(page, "Second question mock:long");
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);
  const field = await edit(page, user(page).last());
  // A shorter answer: the new version leaves less below the message.
  await field.fill("Second question, edited mock:markdown");
  await field.press("Enter");
  await expect(words(user(page).last())).toContainText("edited");
  await answered(page);
  const versions = page.getByRole("group", { name: "Message version" });
  await expect(versions).toContainText("2/2", { timeout: 15_000 });

  for (const offset of [80, 280]) {
    await user(page)
      .last()
      .evaluate((row, wanted) => {
        const viewport = row.closest('[data-slot="message-scroller-viewport"]');
        if (viewport) {
          viewport.scrollTop +=
            row.getBoundingClientRect().top -
            viewport.getBoundingClientRect().top -
            wanted;
        }
      }, offset);
    const before = await topOf(user(page).last());
    for (const [button, position] of [
      ["Previous version", "1/2"],
      ["Next version", "2/2"],
    ] as const) {
      await versions.getByRole("button", { name: button }).click();
      await expect(versions).toContainText(position);
      // Within a pixel: positions are rounded.
      const moved = async () =>
        Math.abs((await topOf(user(page).last())) - before);
      await expect.poll(moved).toBeLessThanOrEqual(1);
      // And it stays there: nothing moves it a moment later.
      await letTimePass(page, 300);
      expect(await moved()).toBeLessThanOrEqual(1);
    }
  }
});

test("a question asked after switching versions is what the view goes to", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "edit-anchor");
  await startChat(page, "First question mock:long");
  await answered(page);
  await send(page, "Second question mock:long");
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);
  const field = await edit(page, user(page).first());
  await field.fill("First question, edited");
  await field.press("Enter");
  await expect(assistant(page)).toHaveCount(1);
  await answered(page);
  const versions = page.getByRole("group", { name: "Message version" });
  await expect(versions).toContainText("2/2", { timeout: 15_000 });
  // Back to the longer version: its questions are history, not just asked.
  await versions.getByRole("button", { name: "Previous version" }).click();
  await expect(assistant(page)).toHaveCount(2);

  await send(page, "Third question");
  await expect(assistant(page)).toHaveCount(3);
  await answered(page);
  await expect(user(page).last()).toBeInViewport();
  await expect(user(page).first()).not.toBeInViewport();
});

test("a message the server refused can be changed and sent", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "edit-unsent");
  await startChat(page, "First question");
  await answered(page);
  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 429,
      json: {
        error: { code: "rate-limited", kind: "rate-limited", reason: "x" },
      },
    }),
  );
  await send(page, "Too much");
  const error = page.locator('[data-kind="rate-limited"]');
  await expect(error).toBeVisible();
  await page.unroute("**/api/chat");
  const field = await edit(page, user(page).last());
  await field.fill("Less");
  await field.press("Enter");
  await expect(words(user(page))).toHaveText(["First question", "Less"]);
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);
  await expect(error).toHaveCount(0);
  // Its first version: there is no other.
  await expect(
    page.getByRole("group", { name: "Message version" }),
  ).toHaveCount(0);
});

test("a refused edit comes back with its text and the reason", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "edit-refused");
  await startChat(page, "First question");
  await answered(page);
  await send(page, "Second question");
  await expect(assistant(page)).toHaveCount(2);
  await answered(page);

  await page.route("**/api/chat", (route) =>
    route.fulfill({
      status: 429,
      json: {
        error: { code: "rate-limited", kind: "rate-limited", reason: "x" },
      },
    }),
  );
  let field = await edit(page, user(page).last());
  await field.fill("Second question, edited");
  await field.press("Enter");
  await expect(page.locator('[data-kind="rate-limited"]')).toBeVisible();
  await expect(field).toHaveValue("Second question, edited");
  await expect(assistant(page)).toHaveCount(2);
  await field.press("Escape");

  field = await edit(page, user(page).first());
  await field.fill("First question, edited");
  await field.press("Enter");
  // The whole conversation is still there, and so is what was typed.
  await expect(page.locator('[data-kind="rate-limited"]')).toBeVisible();
  await expect(field).toHaveValue("First question, edited");
  await expect(assistant(page)).toHaveCount(2);
  await expect(words(user(page).last())).toHaveText("Second question");

  // Closed, nothing is left of it, and the pencil has focus again.
  await field.press("Escape");
  await expect(field).toHaveCount(0);
  await expect(page.locator('[data-kind="rate-limited"]')).toHaveCount(0);
  await expect(words(user(page).first())).toHaveText("First question");
  await expect(
    user(page).first().getByRole("button", { name: "Edit", exact: true }),
  ).toBeFocused();

  // Sent again from the editor it goes through.
  field = await edit(page, user(page).first());
  await field.fill("First question, edited");
  await field.press("Enter");
  await expect(page.locator('[data-kind="rate-limited"]')).toBeVisible();
  await page.unroute("**/api/chat");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(words(user(page))).toHaveText(["First question, edited"]);
  await answered(page);
  await expect(
    page.getByRole("group", { name: "Message version" }),
  ).toContainText("2/2", { timeout: 15_000 });
});

test("a tool that needs approval: approve, and decline", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "approval");
  await startChat(page, "Remind me mock:approval");
  await answered(page);
  // The request waits in the composer's tray; the message says it waits.
  const request = page.getByRole("region", { name: "Email you this note?" });
  await expect(request).toBeVisible();
  await expect(
    assistant(page).last().locator('[data-slot="waiting-line"]'),
  ).toHaveText("Waiting for your approval");
  await request.getByRole("button", { name: "Send note" }).click();
  const note = assistant(page)
    .last()
    .locator('[data-slot="tool-row"][data-tool="sendNoteToSelf"]');
  await expect(note).toHaveText("Sent a note to your email", {
    timeout: 30_000,
  });
  await expect(request).toHaveCount(0);
  await answered(page);

  await startChat(page, "Remind me again mock:approval");
  await answered(page);
  await page
    .getByRole("region", { name: "Email you this note?" })
    .getByRole("button", { name: "Decline" })
    .click();
  await expect(
    assistant(page)
      .last()
      .locator('[data-slot="tool-row"][data-tool="sendNoteToSelf"]'),
  ).toHaveText("Didn't send the note", { timeout: 30_000 });
});

test("asking permission: the card shows what will happen, then approve", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "permission");
  await startChat(page, "Rewrite my draft mock:permission");
  await answered(page);
  const last = assistant(page).last();
  const request = page.getByRole("region", {
    name: "Rewrite all 12 sections of your draft",
  });
  await expect(request).toContainText("Every section is replaced");
  await request.getByRole("button", { name: "Approve" }).click();
  await expect(last).toContainText("Here is the rewritten draft.", {
    timeout: 30_000,
  });
  // The request settles into a row of the answer, which opens onto it.
  await expect(request).toHaveCount(0);
  const row = last.locator(
    '[data-slot="tool-row"][data-tool="requestApproval"]',
  );
  await expect(row).toHaveText(
    "Approved: Rewrite all 12 sections of your draft",
  );
  await row.getByRole("button").click();
  await expect(row).toContainText("Every section is replaced");
  await answered(page);
  expect(problems).toEqual([]);
});

test.describe("in the user's time zone", () => {
  // Not the machine's zone, so the answer proves the browser's zone reached
  // the tool.
  test.use({ timezoneId: "Asia/Tokyo" });

  test("a background tool is a row where it ran", async ({ page, baseURL }) => {
    const problems = watchConsole(page);
    await signedIn(page, baseURL, "background-tool");
    await startChat(page, "What time is it? mock:tool");
    await answered(page);
    const last = assistant(page).last();
    await expect(last).toContainText("where you are (Asia/Tokyo).");
    // A row for the call where it ran, no tool card, no raw output.
    const tool = last
      .locator('[data-slot="activity"]')
      .filter({ hasText: "Checked the time" });
    await expect(tool).toHaveCount(1);
    await expect(last.locator('[data-slot="chat-tool"]')).toHaveCount(0);
    // The user's own time: no place named.
    await expect(tool).not.toContainText("Checked the time in");
    await expect(last).not.toContainText('"timeZone"');
    expect(problems).toEqual([]);
  });
});

test("a web search is one row of steps and the answer cites its sources", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "web-search");
  await startChat(
    page,
    "How do durable workflows survive a crash? mock:search",
  );
  await answered(page);
  const last = assistant(page).last();
  // The thinking, the search and the page read happened together: one row,
  // whose steps are quiet lines, never cards, never their raw output.
  const run = last.locator('[data-slot="activity"]');
  await expect(run).toHaveCount(1);
  await expect(run.getByRole("button").first()).toHaveText("Searched the web");
  await expect(last.locator('[data-slot="chat-tool"]')).toHaveCount(0);
  await run.getByRole("button").first().click();
  const lines = run.locator('[data-slot="tool-row-step"]');
  await expect(lines.nth(0)).toHaveText(
    /Searched for “durable workflows on Postgres”\s*5 results/,
  );
  await expect(lines.nth(1)).toHaveText("Read docs.example.com");
  await expect(last).not.toContainText('"snippet"');
  // The answer's links stay ordinary links, their whole text shown.
  const markdown = last.locator('[data-slot="markdown"]');
  await expect(markdown.locator('[data-slot="chat-source"]')).toHaveCount(0);
  const citation = markdown.getByRole("link", { name: "Example Docs" });
  await expect(citation).toHaveAttribute(
    "href",
    "https://docs.example.com/guides/durable-execution",
  );
  await expect(citation).toHaveAttribute("target", "_blank");
  // The footer's sources action opens a panel with every page found, once,
  // cited ones first.
  await last.getByRole("button", { name: "5 sources" }).click();
  const panel = page.getByRole("dialog", { name: "Sources" });
  const rows = panel.locator('[data-slot="source-row"]');
  await expect(rows).toHaveCount(5);
  await expect(rows.first()).toContainText("Example Docs");
  await expect(rows.first()).toHaveAttribute("target", "_blank");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  // Still there after a reload, from the stored message.
  await page.reload();
  await expect(
    assistant(page).last().getByRole("button", { name: "5 sources" }),
  ).toBeVisible();
  // Both requests are in the ledger, at TinyFish's price: free.
  const chatId = page.url().split("/").at(-1);
  const { rows: charges } = await db.query(
    `select c.operation, c.units, c.cost_nano_usd::int as cost,
       c.credit_micros::int as credits
     from tool_charge c join run on run.id = c.run_id
     where run.chat_id = $1 order by c.operation desc`,
    [chatId],
  );
  expect(charges).toEqual([
    { operation: "tinyfish.search", units: 1, cost: 0, credits: 0 },
    { operation: "tinyfish.fetch", units: 1, cost: 0, credits: 0 },
  ]);
  expect(problems).toEqual([]);
});

test("math renders with KaTeX and a mermaid fence becomes a diagram", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "rich");
  await startChat(page, "How does compound interest work? mock:math");
  await answered(page);
  const markdown = assistant(page).last().locator('[data-slot="markdown"]');
  // `\(…\)` inline, a `$$` block and a `\[…\]` block; no delimiter left.
  await expect(markdown.locator(".katex")).toHaveCount(5);
  await expect(markdown.locator(".katex-display")).toHaveCount(2);
  await expect(markdown).not.toContainText("\\(");
  await expect(markdown).not.toContainText("\\[");
  // A price is text, not math.
  await expect(markdown).toContainText("Starting with $100 and a 5% rate");
  // The diagram replaces its code block, and copying gives its source.
  const diagram = markdown.locator('[data-diagram="mermaid"]');
  await expect(diagram.getByRole("figure", { name: "Diagram" })).toBeVisible({
    timeout: 20_000,
  });
  await expect(diagram.locator("svg").first()).toContainText("Principal");
  await expect(
    markdown.locator('[data-slot="code-block-content"]'),
  ).toHaveCount(0);
  // After a reload the stored answer renders the same way.
  await page.reload();
  await expect(
    assistant(page).last().getByRole("figure", { name: "Diagram" }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(assistant(page).last().locator(".katex-display")).toHaveCount(2);
  expect(problems).toEqual([]);
});

test("questions: answer one at a time, survive a reload, then show the answers", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "questions");
  await startChat(page, "Write me a landing page mock:question");
  await answered(page);
  // The questions wait in the composer's tray.
  const form = page.getByRole("form", { name: "Questions from the assistant" });
  await expect(form).toBeVisible();
  await expect(form).toContainText("Who is the page for?");
  await expect(
    assistant(page).last().locator('[data-slot="waiting-line"]'),
  ).toHaveText("Waiting for your answers");

  // Still waiting after a reload.
  await page.reload();
  await expect(form).toBeVisible();

  // A single choice has no Continue: a pick moves on. A typed answer
  // ("Something else") comes from the composer itself.
  await expect(form.getByRole("button", { name: "Continue" })).toBeHidden();
  const composer = page.getByRole("textbox", { name: "Message" });
  await expect(composer).toHaveAttribute("placeholder", "Something else");
  await composer.fill("Product managers");
  await composer.press("Enter");
  await expect(form).toContainText("When do you need it?");
  await expect(composer).toHaveAttribute("placeholder", "Type your answer");
  await expect(composer).toBeFocused();
  // The form's own button takes the composer's text too.
  await composer.fill("Next week");
  await form.getByRole("button", { name: "Send answers" }).click();
  await expect(composer).toHaveValue("");

  const last = assistant(page).last();
  await expect(last).toContainText("Who is the page for? Product managers", {
    timeout: 30_000,
  });
  await expect(last).toContainText("When do you need it? Next week");
  await expect(form).toHaveCount(0);
  const row = last.locator('[data-slot="tool-row"][data-tool="askUser"]');
  await expect(row.getByRole("button")).toHaveText("Asked you 2 questions");
  await row.getByRole("button").click();
  await expect(row.getByRole("definition")).toHaveText([
    "Product managers",
    "Next week",
  ]);
  await answered(page);
  expect(problems).toEqual([]);
});

test("attachments: an image and a PDF are sent and shown; a wrong type is refused", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "files");
  await page.goto("/", HYDRATED);
  const png = await sharp({
    create: { width: 640, height: 400, channels: 3, background: "#4f7cff" },
  })
    .png()
    .toBuffer();
  const pdf = Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n160\n%%EOF\n",
  );
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles([
      { name: "chart.png", mimeType: "image/png", buffer: png },
      { name: "report.pdf", mimeType: "application/pdf", buffer: pdf },
      {
        name: "notes.zip",
        mimeType: "application/zip",
        buffer: Buffer.from("hi"),
      },
    ]);
  await expect(page.locator('[data-attachment="notes.zip"]')).toContainText(
    "Only images",
  );
  await expect(page.locator('[data-attachment="chart.png"]')).toContainText(
    "Image ·",
  );
  await expect(page.locator('[data-attachment="report.pdf"]')).toContainText(
    "PDF ·",
  );
  await page.getByRole("button", { name: "Remove notes.zip" }).click();
  await send(page, "What are these?");
  await expect(page).toHaveURL(/\/chat\//);
  await answered(page);
  await expect(assistant(page).last()).toContainText("2 attachments");
  await expect(
    user(page).getByRole("button", { name: /chart/i }).first(),
  ).toBeVisible();
  await expect(user(page).getByRole("link", { name: /report/ })).toBeVisible();
  await page.reload();
  await expect(user(page).getByRole("link", { name: /report/ })).toBeVisible();
});

const FIXTURES = "test-fixtures/attachments";

/** The fixtures, with the card label, what the model reads, and pages. */
const DOCUMENTS = [
  { name: "report.docx", label: "Word", reads: "application/pdf", pages: 2 },
  {
    name: "deck.pptx",
    label: "PowerPoint",
    reads: "application/pdf",
    pages: 3,
  },
  { name: "sales.xlsx", label: "Excel", reads: "text/plain", pages: null },
  { name: "sales.csv", label: "CSV", reads: "text/plain", pages: null },
] as const;

test("attachments: Word, PowerPoint, Excel and CSV are read by the model and downloaded as uploaded", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "documents");
  await page.goto("/", HYDRATED);
  const picker = page.locator('input[type="file"]').first();
  await picker.setInputFiles(
    DOCUMENTS.map((file) => `${FIXTURES}/${file.name}`),
  );
  for (const file of DOCUMENTS) {
    const card = page.locator(`[data-attachment="${file.name}"]`);
    // Word and PowerPoint are converted on upload; allow for the converter.
    await expect(card).toContainText(`${file.label} ·`, { timeout: 30_000 });
    if (file.pages) {
      await expect(card).toContainText(`${file.pages} pages`);
    } else {
      await expect(card).not.toContainText("page");
    }
  }

  await send(page, "What are these?");
  await expect(page).toHaveURL(/\/chat\//);
  await answered(page);
  // The mock lists what it was sent: the original names, the types read.
  const answer = assistant(page).last();
  await expect(answer).toContainText("I received 4 attachments");
  for (const file of DOCUMENTS) {
    await expect(answer).toContainText(`${file.name} (${file.reads},`);
  }

  // A sent document is a link that downloads it under its name.
  const chip = (name: string) => user(page).locator(`a[download="${name}"]`);
  const chips = async () => {
    for (const file of DOCUMENTS) {
      // The size is known only in the tab that uploaded the file.
      await expect(
        chip(file.name).locator('[data-slot="message-attachment-file-detail"]'),
      ).toHaveText(new RegExp(`^${file.label}( ·|$)`));
    }
  };
  await chips();
  await page.reload();
  await chips();

  // The download is the file the user attached, byte for byte.
  for (const file of DOCUMENTS) {
    const href = await chip(file.name).getAttribute("href");
    expect(href).toMatch(/^\/api\/attachments\/[0-9a-f-]{36}$/);
    const response = await page.request.get(href ?? "");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-disposition"]).toMatch(/^attachment/);
    expect(
      Buffer.compare(
        await response.body(),
        await readFile(`${FIXTURES}/${file.name}`),
      ),
    ).toBe(0);
  }

  expect(problems).toEqual([]);

  // Files that can't be read are refused with their reason. The browser
  // logs the server's refusal of the password-protected file (a 400);
  // nothing else may appear.
  await page.goto("/", HYDRATED);
  await picker.setInputFiles([
    `${FIXTURES}/password-protected.docx`,
    `${FIXTURES}/legacy.doc`,
  ]);
  await expect(
    page.locator('[data-attachment="password-protected.docx"]'),
  ).toContainText("Password-protected files can't be read.", {
    timeout: 30_000,
  });
  await expect(page.locator('[data-attachment="legacy.doc"]')).toContainText(
    "Old .doc files can't be read. Save it as .docx first.",
  );
  expect(problems).toEqual([
    "Failed to load resource: the server responded with a status of 400 (Bad Request)",
  ]);
});

/** Paste text into the composer, as Ctrl+V does. */
async function paste(page: Page, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await composer(page).focus();
  await page.keyboard.press("ControlOrMeta+v");
}

const LONG_PASTE = "A line of a long paste.\n".repeat(400);

test("a long paste is named after what it holds, and code can be attached", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "paste-types");
  await page.goto("/", HYDRATED);
  const rows = Array.from({ length: 600 }, (_, id) => ({ id, ok: true }));
  const pastes = [
    ["Pasted text.json", "JSON", JSON.stringify(rows, null, 2)],
    [
      "Pasted text.html",
      "HTML",
      `<!doctype html><html><body>${"<p>Hi</p>".repeat(700)}</body></html>`,
    ],
    ["Pasted text.md", "Markdown", `# Notes\n\n${"- **one**\n".repeat(700)}`],
    ["Pasted text.txt", "Text", LONG_PASTE],
  ] as const;
  for (const [name, label, text] of pastes) {
    await paste(page, text);
    await expect(page.locator(`[data-attachment="${name}"]`)).toContainText(
      `${label} ·`,
    );
  }
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: "main.ts",
      mimeType: "video/mp2t",
      buffer: Buffer.from("export const a = 1;\n"),
    });
  await expect(page.locator('[data-attachment="main.ts"]')).toContainText(
    "Text ·",
  );
  await expect(composer(page)).toHaveValue("");

  await send(page, "What are these?");
  await answered(page);
  const answer = assistant(page).last();
  await expect(answer).toContainText("I received 5 attachments");
  for (const name of [...pastes.map(([name]) => name), "main.ts.txt"]) {
    await expect(answer).toContainText(`${name} (text/plain,`);
    await expect(user(page).locator(`a[download="${name}"]`)).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("a long paste is attached, survives a reload, goes back into the field, and is sent as a file", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  await signedIn(page, baseURL, "paste");
  await page.goto("/", HYDRATED);
  const card = page.locator('[data-attachment="Pasted text.txt"]');

  // A few paragraphs stay text.
  const short = "A paragraph someone pasted. ".repeat(60);
  await paste(page, short);
  await expect(composer(page)).toHaveValue(short);
  await composer(page).fill("Summarise: ");

  await paste(page, LONG_PASTE);
  await expect(card).toContainText("Text ·");
  await expect(composer(page)).toHaveValue("Summarise: ");
  await page.reload(HYDRATED);
  await expect(card).toContainText("Text ·");
  await expect(composer(page)).toHaveValue("Summarise: ");

  await page
    .getByRole("button", { name: "Show Pasted text.txt in the text field" })
    .click();
  await expect(composer(page)).toHaveValue(`Summarise: ${LONG_PASTE}`);
  await expect(composer(page)).toBeFocused();
  await expect(card).toHaveCount(0);

  await composer(page).fill("");
  await paste(page, LONG_PASTE);
  await expect(card).toContainText("Text ·");
  await send(page, "Summarise this");
  await expect(page).toHaveURL(/\/chat\//);
  await answered(page);
  await expect(assistant(page).last()).toContainText("Pasted text.txt");
  await expect(card).toHaveCount(0);
  const sent = user(page).getByRole("link", { name: /Pasted text/ });
  const response = await page.request.get(
    (await sent.getAttribute("href")) ?? "",
  );
  expect(await response.text()).toBe(LONG_PASTE);
  // Nothing of it waits for the next new chat.
  await page.goto("/", HYDRATED);
  await expect(composer(page)).toHaveValue("");
  await expect(card).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("a long paste whose upload fails holds the message until it is dealt with", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "paste-fail");
  await page.goto("/", HYDRATED);
  await page.route("**/api/attachments", (route) => route.abort());
  await composer(page).fill("Summarise: ");
  await paste(page, LONG_PASTE);
  const card = page.locator('[data-attachment="Pasted text.txt"]');
  await expect(card).toContainText("The connection was lost. Try again.");
  const sendButton = page.getByRole("button", { name: "Send message" });
  await expect(sendButton).toBeDisabled();

  await page.unroute("**/api/attachments");
  await page.getByRole("button", { name: "Retry Pasted text.txt" }).click();
  await expect(card).toContainText("Text ·");
  await expect(sendButton).toBeEnabled();
});

test("a long paste in a new chat waits there, uploaded once", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "paste-leave");
  await startChat(page, "Hello");
  await answered(page);
  const uploads: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && /attachments$/.test(request.url())) {
      uploads.push(request.url());
    }
  });
  await page.goto("/", HYDRATED);
  await paste(page, LONG_PASTE);
  const card = page
    .locator('[data-attachment="Pasted text.txt"]')
    .filter({ visible: true });
  await expect(card).toContainText("Text ·");
  await sidebarChats(page).first().click();
  await expect(user(page)).toHaveCount(1);
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "New chat" }).first().click();
  await expect(card).toContainText("Text ·");
  await page.reload(HYDRATED);
  await expect(card).toContainText("Text ·");
  expect(uploads).toHaveLength(1);
});

test("editing a queued message brings its long paste back", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "paste-queue");
  await startChat(page, "mock:slow");
  await expect(assistant(page).last()).toHaveAttribute(
    "data-status",
    "streaming",
  );
  await paste(page, LONG_PASTE);
  const card = page.locator('[data-attachment="Pasted text.txt"]');
  await expect(card).toContainText("Text ·");
  await composer(page).fill("And this?");
  await page.getByRole("button", { name: "Queue message" }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Edit queued message" }).click();
  await expect(card).toContainText("Text ·");
  await expect(composer(page)).toHaveValue("And this?");
  await expect(
    page.getByRole("button", {
      name: "Show Pasted text.txt in the text field",
    }),
  ).toBeVisible();
});

test("attachments: a turn over the conversation's budget is refused with what to do", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "budget");
  await page.goto("/", HYDRATED);
  await page
    .locator('input[type="file"]')
    .first()
    .setInputFiles(`${FIXTURES}/report.docx`);
  await expect(page.locator('[data-attachment="report.docx"]')).toContainText(
    "2 pages",
    { timeout: 30_000 },
  );
  // Stand-in for a conversation that collected more pages than one request
  // can carry (MAX_CONVERSATION_PDF_PAGES).
  await db.query("update attachment set page_count = 501 where user_id = $1", [
    session.userId,
  ]);
  await send(page, "Summarise this");
  const error = page
    .locator('[data-slot="chat-error"]')
    .filter({ visible: true });
  await expect(error).toHaveAttribute("data-kind", "context-length");
  await expect(error).toContainText(
    "This chat holds more files than the model can read at once, so start a new chat or send fewer or smaller files.",
  );
  await expect(
    error.getByRole("link", { name: "Start a new chat" }),
  ).toBeVisible();
  // The browser logs the refused request (413); nothing else may appear.
  expect(problems).toEqual([
    "Failed to load resource: the server responded with a status of 413 (Payload Too Large)",
  ]);
});

const ERRORS = [
  ["rate-limit", "rate-limited"],
  ["overloaded", "overloaded"],
  ["refusal", "refused"],
  ["context-length", "context-length"],
  ["spend-limit", "spend-limit"],
  ["network", "network"],
  ["stream-error", "overloaded"],
] as const;

test("each failure shows its error, with a retry where it helps", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "errors");
  for (const [trigger, kind] of ERRORS) {
    await startChat(page, `Try mock:${trigger}`);
    await answered(page);
    const error = page
      .locator('[data-slot="chat-error"]')
      .filter({ visible: true });
    await expect(error).toHaveAttribute("data-kind", kind);
    if (kind === "spend-limit") {
      // Nothing to retry; usage is admin-only, so no link to it either.
      await expect(
        error.getByRole("button", { name: /Try again/ }),
      ).toHaveCount(0);
      await expect(error.getByRole("link")).toHaveCount(0);
    } else {
      await expect(
        error.getByRole("button", { name: /Try again/ }),
      ).toBeVisible();
    }
  }
  // A model fallback answers, with a notice instead of an error.
  await startChat(page, "Try mock:fallback");
  await answered(page);
  await expect(
    page.locator('[data-notice="fallback"]').filter({ visible: true }),
  ).toBeVisible();
});

test("rename, pin, archive and delete from the list", async ({
  page,
  baseURL,
}) => {
  await signedIn(page, baseURL, "list");
  await startChat(page, "First chat");
  await answered(page);
  await startChat(page, "Second chat");
  await answered(page);
  const row = (name: string) =>
    page
      .getByRole("navigation", { name: "Conversations" })
      .getByRole("listitem")
      .filter({ hasText: name });
  await expect(row("First chat")).toBeVisible({ timeout: 20_000 });

  // Rename inline.
  await row("First chat").hover();
  await row("First chat")
    .getByRole("button", { name: /Options for/ })
    .click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const field = page.getByRole("textbox", { name: "Chat title" });
  await field.fill("Renamed chat");
  await field.press("Enter");
  await expect(row("Renamed chat")).toBeVisible();

  // Pin: it moves to the Pinned group.
  await row("Renamed chat").hover();
  await row("Renamed chat")
    .getByRole("button", { name: /Options for/ })
    .click();
  await page.getByRole("menuitem", { name: "Pin" }).click();
  await expect(page.getByRole("heading", { name: "Pinned" })).toBeVisible();

  // Archive, then undo from the toast.
  await row("Renamed chat").hover();
  await row("Renamed chat")
    .getByRole("button", { name: /Options for/ })
    .click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(row("Renamed chat")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row("Renamed chat")).toBeVisible();

  // Delete, after confirming.
  await row("Second chat").hover();
  await row("Second chat")
    .getByRole("button", { name: /Options for/ })
    .click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete chat" }).click();
  await expect(row("Second chat")).toHaveCount(0);
  // The server confirmed it (a reload before that would cancel the action).
  await expect(page.getByText("Chat deleted")).toBeVisible();
  await page.reload();
  await expect(row("Renamed chat")).toBeVisible();
  await expect(row("Second chat")).toHaveCount(0);
});

/**
 * A chat of `count` messages, user and assistant in turn, seeded straight
 * into the database (no model runs); `texts` replaces some by index.
 */
async function seedChat(
  userId: string,
  title: string,
  count: number,
  texts: Record<number, string>,
) {
  const chatId = crypto.randomUUID();
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  await db.query(
    `insert into chat (id, user_id, title, model_id, effort)
     values ($1, $2, $3, 'claude-opus-5-6', 'medium')`,
    [chatId, userId, title],
  );
  for (const [index, id] of ids.entries()) {
    const text =
      texts[index] ??
      `Message ${index}: ${"Plenty of ordinary words to give the message some height. ".repeat(6)}`;
    await db.query(
      `insert into message (id, chat_id, parent_id, role, parts, status, created_at)
       values ($1, $2, $3, $4, $5, 'completed',
         now() - make_interval(secs => $6))`,
      [
        id,
        chatId,
        ids[index - 1] ?? null,
        index % 2 === 0 ? "user" : "assistant",
        JSON.stringify([{ type: "text", text }]),
        count - index,
      ],
    );
  }
  await db.query("update chat set selected_leaf_id = $1 where id = $2", [
    ids.at(-1),
    chatId,
  ]);
  return { chatId, ids };
}

test("search finds words in messages and opens the chat at the match", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "search");
  const { chatId, ids } = await seedChat(
    session.userId,
    "Island logistics",
    30,
    {
      3: "The **Zanzibar** ferries leave at seven, so book the early one.",
    },
  );
  const target = ids[3] ?? "";
  await page.goto("/", HYDRATED);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder("Search chats…").fill("zanzib FERR");
  const result = page.getByRole("option", { name: /Island logistics/ });
  await expect(result).toContainText("ferries leave at seven");
  await expect(result.locator("mark")).toHaveText(["Zanzibar", "ferries"]);
  await page.keyboard.press("Enter");

  // The chat opens at the match, highlighted, and the URL is the chat's.
  await expect(page).toHaveURL(new RegExp(`/chat/${chatId}$`));
  const message = page
    .locator(`[data-message-id="${target}"]`)
    .filter({ visible: true });
  await expect(message).toBeInViewport();
  await expect(
    page.locator(`[data-message-id="${ids.at(-1)}"]`).filter({ visible: true }),
  ).not.toBeInViewport();

  // Nobody else finds it, and nobody signed out can search.
  const other = await signIn(db, baseURL ?? "", "search-other");
  const theirs = await fetch(`${baseURL}/api/chats/search?q=zanzibar`, {
    headers: { cookie: other.cookie },
  });
  expect(await theirs.json()).toEqual({ items: [] });
  const anonymous = await fetch(`${baseURL}/api/chats/search?q=zanzibar`);
  expect(anonymous.status).toBe(401);
  expect(problems).toEqual([]);
});

test("a chat that isn't yours is not found", async ({ page, baseURL }) => {
  await signedIn(page, baseURL, "notfound");
  await page.goto(`/chat/${crypto.randomUUID()}`);
  await expect(
    page.getByRole("heading", { name: "This chat doesn't exist" }),
  ).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("send, read, and use the sidebar sheet", async ({ page, baseURL }) => {
    const problems = watchConsole(page);
    await signedIn(page, baseURL, "phone");
    await startChat(page, "Hi from a phone mock:markdown");
    await answered(page);
    await expect(assistant(page).last()).toContainText("Comparing the options");
    // No horizontal overflow: wide tables scroll inside their own box.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Open sidebar" }).click();
    const sheet = page.getByRole("dialog");
    await expect(
      sheet.getByRole("link", { name: /Hi from a phone/ }),
    ).toBeVisible({
      timeout: 20_000,
    });
    await sheet.getByRole("button", { name: "New chat" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: /What's on your mind/ }),
    ).toBeVisible();
    expect(problems).toEqual([]);
  });
});

test("a chat made with a retired model goes on with its successor", async ({
  page,
  baseURL,
}) => {
  const problems = watchConsole(page);
  const session = await signedIn(page, baseURL, "retired");
  const { chatId } = await seedChat(session.userId, "Older chat", 2, {});
  await db.query("update chat set model_id = 'claude-opus-5-5' where id = $1", [
    chatId,
  ]);
  await page.goto(`/chat/${chatId}`, HYDRATED);
  const picker = page
    .locator('[data-slot="model-selector-trigger"]')
    .filter({ visible: true });
  await expect(picker).toContainText("Opus 5.6");
  await picker.click();
  for (const name of ["Claude Opus 5.6", "Claude Sonnet 5.6"]) {
    await expect(page.getByRole("option", { name })).toBeVisible();
  }
  await expect(page.getByRole("option", { name: /5\.5/ })).toHaveText([
    /Haiku/,
  ]);
  await page.keyboard.press("Escape");

  await composer(page).fill("Go on");
  await composer(page).press("Enter");
  await expect
    .poll(async () => {
      const { rows } = await db.query<{ requested_model_id: string }>(
        "select requested_model_id from run where chat_id = $1 and status = 'completed'",
        [chatId],
      );
      return rows.map((row) => row.requested_model_id);
    })
    .toEqual(["claude-opus-5-6"]);
  expect(problems).toEqual([]);
});
