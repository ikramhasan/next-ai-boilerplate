import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run, turnStart } from "@/db/schema/chat";
import { claimTurnStart, releaseTurnStart } from "@/lib/ai/chat/chat-store";
import {
  MAX_CONCURRENT_RUNS_PER_USER,
  TURN_START_TTL_MS,
} from "@/lib/ai/limits";
import { uniqueEmail } from "./auth-harness";

/*
 * The concurrency cap's check-and-claim (`claimTurnStart`): parallel starts
 * of one user are counted one after another, running runs count, released
 * and expired claims do not.
 */

const userIds: string[] = [];

async function seedUser(label: string): Promise<string> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  return row.id;
}

async function seedRunningRun(userId: string) {
  const chatId = crypto.randomUUID();
  const answerId = crypto.randomUUID();
  await db
    .insert(chat)
    .values({ id: chatId, userId, modelId: "m", effort: "medium" });
  await db.insert(message).values({
    id: answerId,
    chatId,
    role: "assistant",
    parts: [],
    status: "streaming",
  });
  await db.insert(run).values({
    id: `wrun_test_${crypto.randomUUID()}`,
    chatId,
    userId,
    assistantMessageId: answerId,
    trigger: "submit",
    requestedModelId: "m",
    effort: "medium",
  });
}

afterAll(async () => {
  await db.delete(user).where(inArray(user.id, userIds));
  await closeDb();
});

describe("claimTurnStart", () => {
  it("lets exactly the cap through when many start at once", async () => {
    const userId = await seedUser("claim-race");
    const claims = await Promise.all(
      Array.from({ length: 25 }, () => claimTurnStart(userId)),
    );
    expect(claims.filter(Boolean)).toHaveLength(MAX_CONCURRENT_RUNS_PER_USER);
    // Another user is not affected.
    expect(await claimTurnStart(await seedUser("claim-other"))).toBeTruthy();
  });

  it("counts running runs, and frees released and expired claims", async () => {
    const userId = await seedUser("claim-runs");
    await seedRunningRun(userId);
    const first = await claimTurnStart(userId);
    const second = await claimTurnStart(userId);
    expect(first && second).toBeTruthy();
    expect(await claimTurnStart(userId)).toBeNull();

    await releaseTurnStart(first ?? "");
    const third = await claimTurnStart(userId);
    expect(third).toBeTruthy();
    expect(await claimTurnStart(userId)).toBeNull();

    // A claim left by a process that died mid-start stops counting.
    await db
      .update(turnStart)
      .set({ createdAt: new Date(Date.now() - TURN_START_TTL_MS - 1000) })
      .where(eq(turnStart.id, third ?? ""));
    expect(await claimTurnStart(userId)).toBeTruthy();
    const rows = await db
      .select({ id: turnStart.id })
      .from(turnStart)
      .where(eq(turnStart.userId, userId));
    expect(rows.map((row) => row.id)).not.toContain(third);
  });
});
