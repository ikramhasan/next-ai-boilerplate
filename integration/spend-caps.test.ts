import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run } from "@/db/schema/chat";
import { spendCapReached } from "@/lib/ai/chat/chat-store";
import { getUsageSummary } from "@/lib/ai/chat/data";
import {
  DAILY_SPEND_CAP_NANO_USD,
  GLOBAL_DAILY_SPEND_CAP_NANO_USD,
} from "@/lib/ai/limits";
import { uniqueEmail } from "./auth-harness";

/*
 * The daily spend caps checked before every run: the user's own, then the
 * global breaker over every user's calls. Interrupted calls count with the
 * cost of their known input. The rows sit on a day long past, so they can
 * never trip the breaker of a server sharing this database.
 */

const id = () => crypto.randomUUID();
const DAY = new Date(Date.UTC(2001, 1, 3, 12));
const NEXT_DAY = new Date(Date.UTC(2001, 1, 4, 12));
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

let modest: string;
let capped: string;

beforeAll(async () => {
  // Just under the user cap: $9 completed plus an interrupted call whose
  // known input cost $0.50.
  modest = await seedUser("caps-modest", [
    { costNanoUsd: 9 * USD },
    { status: "interrupted", costNanoUsd: USD / 2, inputTokens: 5000 },
  ]);
  capped = await seedUser("caps-capped", [
    { costNanoUsd: DAILY_SPEND_CAP_NANO_USD },
  ]);
  // Everyone else together: enough to reach the global breaker.
  await seedUser("caps-crowd", [
    {
      costNanoUsd:
        GLOBAL_DAILY_SPEND_CAP_NANO_USD - DAILY_SPEND_CAP_NANO_USD - 9 * USD,
    },
  ]);
});

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, userIds));
  await closeDb();
});

describe("spendCapReached", () => {
  it("refuses a user at their own cap before looking at everyone", async () => {
    expect(await spendCapReached(capped, DAY)).toEqual({
      scope: "user",
      spentNanoUsd: DAILY_SPEND_CAP_NANO_USD,
    });
  });

  it("trips the global breaker for a user under their own cap", async () => {
    const result = await spendCapReached(modest, DAY);
    expect(result?.scope).toBe("global");
    // Everyone's calls that day, the interrupted call's known cost included.
    expect(result?.spentNanoUsd).toBe(
      GLOBAL_DAILY_SPEND_CAP_NANO_USD + USD / 2,
    );
  });

  it("resets at the next UTC midnight", async () => {
    expect(await spendCapReached(modest, NEXT_DAY)).toBeNull();
    expect(await spendCapReached(capped, NEXT_DAY)).toBeNull();
  });
});

describe("interrupted calls in the usage summary", () => {
  it("counts them, and their known cost, alongside completed calls", async () => {
    const summary = await getUsageSummary(
      { userId: modest },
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
