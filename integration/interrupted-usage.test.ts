import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { getUsageSummary } from "@/lib/ai/chat/data";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Interrupted calls in the usage summary: counted, with the cost of their
 * known input. The rows sit on a day long past.
 */

const id = () => crypto.randomUUID();
const DAY = new Date(Date.UTC(2001, 1, 3, 12));
const USD = 1_000_000_000;

const userIds: string[] = [];

async function seedUser(
  label: string,
  calls: Partial<typeof modelCall.$inferInsert>[],
): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  const chatId = id();
  const answerId = id();
  const runId = `wrun_test_${id()}`;
  await db
    .insert(chat)
    .values({ id: chatId, userId: row.id, modelId: "m", effort: "medium" });
  await db.insert(message).values({
    id: answerId,
    chatId,
    role: "assistant",
    parts: [],
    status: "completed",
  });
  await db.insert(run).values({
    id: runId,
    chatId,
    userId: row.id,
    assistantMessageId: answerId,
    trigger: "submit",
    requestedModelId: "m",
    effort: "medium",
    status: "completed",
  });
  await db.insert(modelCall).values(
    calls.map((overrides, index) => ({
      runId,
      userId: row.id,
      callKey: `${runId}:step_${index}:1`,
      stepId: `step_${index}`,
      attempt: 1,
      requestedModelId: "m",
      servedModelId: "m",
      startedAt: DAY,
      finishedAt: DAY,
      createdAt: DAY,
      ...overrides,
    })),
  );
  return row.id;
}

let spender: string;

beforeAll(async () => {
  // $9 completed plus an interrupted call whose known input cost $0.50.
  spender = await seedUser("interrupted", [
    { costNanoUsd: 9 * USD },
    { status: "interrupted", costNanoUsd: USD / 2, inputTokens: 5000 },
  ]);
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("interrupted calls in the usage summary", () => {
  it("counts them, and their known cost, alongside completed calls", async () => {
    const summary = await getUsageSummary(
      { userId: spender },
      {
        from: new Date(Date.UTC(2001, 1, 3)),
        to: new Date(Date.UTC(2001, 1, 4)),
      },
    );
    expect(summary.totals.modelCalls).toBe(2);
    expect(summary.totals.interruptedCalls).toBe(1);
    expect(summary.totals.costNanoUsd).toBe(9 * USD + USD / 2);
    expect(summary.totals.inputTokens).toBe(5000);
  });
});
