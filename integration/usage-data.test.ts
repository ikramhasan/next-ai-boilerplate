import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { getTodaySpend, getUsageSummary } from "@/lib/ai/chat/data";
import { DAILY_SPEND_CAP_NANO_USD } from "@/lib/ai/limits";
import { uniqueEmail } from "./auth-harness";

/*
 * The usage page's queries against the real database: today's spend
 * against the cap, by UTC day, and only ever the asking user's rows. Two
 * users get calls on the same days; each must see exactly their own.
 */

const id = () => crypto.randomUUID();

// "Now" is fixed: 2026-12-14 10:00 UTC. Today's window opens at midnight.
const NOW = new Date(Date.UTC(2026, 11, 14, 10));
const TODAY_EARLY = new Date(Date.UTC(2026, 11, 14, 0, 0, 1));
const TODAY_LATE = new Date(Date.UTC(2026, 11, 14, 9, 59));
const YESTERDAY_LATE = new Date(Date.UTC(2026, 11, 13, 23, 59, 59));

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
  await db.insert(chat).values({
    id: chatId,
    userId: row.id,
    modelId: "claude-opus-5-5",
    effort: "medium",
  });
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
    requestedModelId: "claude-opus-5-5",
    effort: "medium",
    status: "completed",
  });
  if (calls.length === 0) {
    return row.id;
  }
  await db.insert(modelCall).values(
    calls.map((overrides, index) => ({
      runId,
      userId: row.id,
      callKey: `${runId}:step_${index}:1`,
      stepId: `step_${index}`,
      attempt: 1,
      requestedModelId: "claude-opus-5-5",
      servedModelId: "claude-opus-5-5",
      inputTokens: 1000,
      inputNoCacheTokens: 100,
      cacheReadTokens: 800,
      cacheWriteTokens: 100,
      outputTokens: 200,
      totalTokens: 1200,
      costNanoUsd: 1_000_000,
      startedAt: NOW,
      finishedAt: NOW,
      ...overrides,
    })),
  );
  return row.id;
}

let alice: string;
let bob: string;
let carol: string;

beforeAll(async () => {
  alice = await seedUser("usage-alice", [
    { costNanoUsd: 2_000_000_000, createdAt: TODAY_EARLY },
    { costNanoUsd: 500_000_000, createdAt: TODAY_LATE },
    // Unknown price: counted as a call, not as spend.
    { costNanoUsd: null, unpricedReason: "unknown-model", createdAt: NOW },
    // Yesterday's spend never counts against today's cap.
    { costNanoUsd: 9_000_000_000, createdAt: YESTERDAY_LATE },
  ]);
  bob = await seedUser("usage-bob", [
    { costNanoUsd: 7_000_000_000, createdAt: TODAY_LATE },
    {
      costNanoUsd: 3_000_000,
      servedModelId: "claude-haiku-5-5",
      createdAt: YESTERDAY_LATE,
    },
  ]);
  carol = await seedUser("usage-carol", []);
});

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, userIds));
  await closeDb();
});

describe("getTodaySpend", () => {
  it("counts only the user's calls since UTC midnight", async () => {
    const today = await getTodaySpend({ userId: alice }, NOW);
    expect(today).toEqual({
      dayStart: new Date(Date.UTC(2026, 11, 14)),
      resetsAt: new Date(Date.UTC(2026, 11, 15)),
      spentNanoUsd: 2_500_000_000,
      capNanoUsd: DAILY_SPEND_CAP_NANO_USD,
      modelCalls: 3,
      unpricedCalls: 1,
    });
  });

  it("never includes another user's spend", async () => {
    const [ofBob, ofCarol] = await Promise.all([
      getTodaySpend({ userId: bob }, NOW),
      getTodaySpend({ userId: carol }, NOW),
    ]);
    expect(ofBob).toMatchObject({
      spentNanoUsd: 7_000_000_000,
      modelCalls: 1,
      unpricedCalls: 0,
    });
    expect(ofCarol).toMatchObject({
      spentNanoUsd: 0,
      modelCalls: 0,
      unpricedCalls: 0,
    });
  });
});

describe("getUsageSummary isolation", () => {
  const range = {
    from: new Date(Date.UTC(2026, 11, 13)),
    to: new Date(Date.UTC(2026, 11, 15)),
  };

  it("sums one user's calls by day and model, nobody else's", async () => {
    const [ofAlice, ofBob, ofCarol] = await Promise.all([
      getUsageSummary({ userId: alice }, range),
      getUsageSummary({ userId: bob }, range),
      getUsageSummary({ userId: carol }, range),
    ]);
    expect(ofAlice.totals).toMatchObject({
      modelCalls: 4,
      unpricedCalls: 1,
      costNanoUsd: 11_500_000_000,
      totalTokens: 4800,
    });
    expect(ofAlice.byDay.map((day) => [day.day, day.costNanoUsd])).toEqual([
      ["2026-12-13", 9_000_000_000],
      ["2026-12-14", 2_500_000_000],
    ]);
    expect(ofAlice.byModel.map((model) => model.model)).toEqual([
      "claude-opus-5-5",
    ]);
    expect(ofBob.totals).toMatchObject({
      modelCalls: 2,
      costNanoUsd: 7_003_000_000,
    });
    expect(ofBob.byModel.map((model) => model.model)).toEqual([
      "claude-opus-5-5",
      "claude-haiku-5-5",
    ]);
    expect(ofCarol.totals.modelCalls).toBe(0);
    expect(ofCarol.byDay).toEqual([]);
    expect(ofCarol.byModel).toEqual([]);
  });
});
