import { expect, test } from "@playwright/test";
import type { Client } from "pg";
import { formatCount } from "../src/components/usage/usage-format";
import {
  mockTitle,
  mockTitleUsage,
  mockUsage,
  scriptFor,
} from "../src/lib/ai/mock/scenarios";
import { formatCost } from "../src/lib/ai/pricing/format";
import {
  ChatClient,
  database,
  signInAdmin,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * The usage dashboard against the production build with the mock model:
 * one chat message makes two billed calls (the answer and the title), and
 * the user's admin page (usage is admin-only) shows exactly the mock's
 * token counts and the recorded cost.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

test("usage shows the tokens and cost of a mock chat turn", async ({
  baseURL,
  context,
  page,
}) => {
  const session = await signInAdmin(db, baseURL ?? "", "usage");
  const chat = new ChatClient(session);
  const chatId = crypto.randomUUID();
  const text = "Hello there, what can you do?";
  const turn = await chat.send(chatId, text);
  expect(turn.finished).toBe(true);
  await waitForIdle(db, chatId);
  // The title call is recorded after the answer; wait for both.
  await expect
    .poll(async () => {
      const { rows } = await db.query<{ count: string }>(
        "select count(*) from model_call where user_id = $1",
        [session.userId],
      );
      return Number(rows[0]?.count);
    })
    .toBe(2);

  const answer = mockUsage(
    1,
    scriptFor({
      scenario: "default",
      afterTool: false,
      denied: false,
      messageCount: 1,
      attachments: [],
      toolResult: "",
    }),
  );
  const title = mockTitleUsage(mockTitle(text));
  const { rows } = await db.query<{ cost: string }>(
    "select coalesce(sum(cost_nano_usd), 0) as cost from model_call where user_id = $1",
    [session.userId],
  );
  const cost = Number(rows[0]?.cost);

  const url = new URL(baseURL ?? "");
  await context.addCookies(
    session.cookie.split("; ").map((pair) => {
      const index = pair.indexOf("=");
      return {
        name: pair.slice(0, index),
        value: pair.slice(index + 1),
        domain: url.hostname,
        path: "/",
      };
    }),
  );
  await page.goto(`/admin/users/${session.userId}?range=7d`);

  // A widget by its exact title, counting only what is on screen: a hidden
  // copy of the dashboard (a streamed Suspense boundary waiting in React's
  // hidden container to be revealed, or a page Next.js keeps hidden for
  // back/forward navigation) is not what a user sees.
  const widget = (title: string) =>
    page
      .locator("[data-slot=widget]")
      .filter({ visible: true })
      .filter({ has: page.getByText(title, { exact: true }) });
  const spend = widget("Spend");
  await expect(
    spend.getByText(formatCost(cost), { exact: true }),
  ).toBeVisible();
  await expect(spend.getByText("2", { exact: true })).toBeVisible();
  const total = answer.input + answer.output + title.input + title.output;
  expect(total).toBeGreaterThan(0);
  await expect(
    spend.getByText(formatCount(total, "en"), { exact: true }),
  ).toBeVisible();

  const byType = widget("Tokens by type");
  for (const count of [
    answer.noCache + title.noCache,
    answer.cacheRead + title.cacheRead,
    answer.cacheWrite + title.cacheWrite,
  ]) {
    await expect(
      byType.getByText(formatCount(count, "en"), { exact: true }).first(),
    ).toBeVisible();
  }

  const byModel = page.getByRole("table", { name: "Usage by model" });
  await expect(byModel.getByRole("row")).toHaveCount(3);
});
