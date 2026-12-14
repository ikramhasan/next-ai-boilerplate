import { expect, test } from "@playwright/test";
import type { Client } from "pg";
import {
  assemble,
  ChatClient,
  database,
  signIn,
  storedMessage,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * Credits through the real durable run (production build, mock model):
 * a run whose owner runs out of credits stops before its next model call
 * with the `out-of-credits` error and keeps what it wrote, the next turn is
 * refused with 402, and a stopped answer is charged for what it streamed.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

async function client(baseURL: string | undefined, label: string) {
  return new ChatClient(await signIn(db, baseURL ?? "", label));
}

test("a run stops before its next model call once credits run out", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "credits-out");
  // One micro-credit: the first model call spends past it.
  await db.query(
    "insert into credit_grant (user_id, kind, amount_micros) values ($1, 'signup', 1)",
    [chat.session.userId],
  );
  const chatId = crypto.randomUUID();
  // The mock calls a tool, then needs a second model call to answer.
  const live = await chat.send(chatId, "What time is it? mock:tool");
  expect(live.status).toBe(200);
  expect(live.finished).toBe(true);
  const message = await assemble(live.chunks);
  expect(message?.metadata).toMatchObject({
    status: "failed",
    error: { kind: "out-of-credits" },
  });
  await waitForIdle(db, chatId);
  const stored = await storedMessage(
    db,
    live.headers.get("x-message-id") ?? "",
  );
  expect(stored.status).toBe("failed");
  // What the first call wrote is kept.
  expect(stored.parts.some((part) => part.type === "tool-getCurrentTime")).toBe(
    true,
  );
  const { rows: runs } = await db.query(
    "select status, error->>'kind' as kind, credit_micros from run where id = $1",
    [live.headers.get("x-workflow-run-id")],
  );
  expect(runs[0]).toMatchObject({ status: "failed", kind: "out-of-credits" });
  // Only the first call was made (and charged); the title is charged too.
  const { rows: calls } = await db.query(
    "select purpose, credit_micros from model_call where user_id = $1",
    [chat.session.userId],
  );
  expect(calls.filter((call) => call.purpose === "chat")).toHaveLength(1);
  for (const call of calls) {
    expect(Number(call.credit_micros)).toBeGreaterThan(0);
  }

  const refused = await chat.post({
    id: chatId,
    trigger: "submit-message",
    message: {
      id: crypto.randomUUID(),
      role: "user",
      parts: [{ type: "text", text: "Again" }],
    },
  });
  expect(refused.status).toBe(402);
});

test("a stopped answer is charged for the output it streamed", async ({
  baseURL,
}) => {
  const chat = await client(baseURL, "credits-stop");
  const chatId = crypto.randomUUID();
  let stopped: Promise<{ status: number }> | undefined;
  let streamed = 0;
  await chat.send(chatId, "Slowly mock:slow", {
    onChunk: (chunk) => {
      if (chunk.type === "text-delta") {
        streamed += chunk.delta.length;
        if (!stopped && streamed > 200) {
          stopped = chat.stop(chatId);
        }
      }
    },
  });
  expect((await stopped)?.status).toBe(202);
  await waitForIdle(db, chatId);
  const { rows } = await db.query(
    `select status, cost_nano_usd, estimated_output_tokens,
            estimated_cost_nano_usd, credit_markup_bps, credit_micros
       from model_call where user_id = $1 and purpose = 'chat'`,
    [chat.session.userId],
  );
  expect(rows).toHaveLength(1);
  const call = rows[0];
  expect(call.status).toBe("interrupted");
  expect(Number(call.estimated_output_tokens)).toBeGreaterThan(0);
  expect(Number(call.estimated_cost_nano_usd)).toBeGreaterThan(0);
  // More than the input side alone would cost.
  const inputOnly = Math.ceil(
    (Number(call.cost_nano_usd) * (10_000 + call.credit_markup_bps)) / 100_000,
  );
  expect(Number(call.credit_micros)).toBeGreaterThan(inputOnly);
});
