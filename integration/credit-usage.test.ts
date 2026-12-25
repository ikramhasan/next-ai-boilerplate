import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, modelCall, run, toolCharge } from "@/db/schema/chat";
import { getCreditUsage } from "@/lib/credits/usage";
import { USAGE_DAYS } from "@/lib/credits/usage-types";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

vi.mock("next/headers", () => import("./next-headers-mock"));

/*
 * The user's own Usage page against the real database: credits by calendar
 * day in the user's time zone (zero-filled, today last), and by chat, with
 * dictation and deleted chats as their own rows. Another user's charges
 * and anything older than the window never count.
 */

const MODEL = "claude-opus-5-6";
const userIds: string[] = [];
let seq = 0;

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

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

async function seedChat(userId: string, title: string | null) {
  const chatId = crypto.randomUUID();
  const answerId = crypto.randomUUID();
  const runId = `wrun_usage_${crypto.randomUUID()}`;
  await db
    .insert(chat)
    .values({ id: chatId, userId, modelId: MODEL, effort: "medium", title });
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
    userId,
    assistantMessageId: answerId,
    trigger: "submit",
    requestedModelId: MODEL,
    effort: "medium",
  });
  return { chatId, runId };
}

async function charge(
  userId: string,
  runId: string | null,
  credits: number,
  at: Date,
  purpose: "chat" | "title" | "dictation" | "transcription" = "chat",
) {
  seq += 1;
  await db.insert(modelCall).values({
    runId,
    userId,
    callKey: `usage-test:${crypto.randomUUID()}`,
    stepId: `step_${seq}`,
    attempt: 1,
    purpose,
    status: "completed",
    requestedModelId: MODEL,
    servedModelId: MODEL,
    creditMicros: credits * 1_000_000,
    startedAt: at,
    createdAt: at,
  });
}

/** `now`'s date in `timeZone`, as `YYYY-MM-DD`. */
function today(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

describe("getCreditUsage", () => {
  it("sums by day and by chat, with dictation and deleted chats apart", async () => {
    const userId = await seedUser("usage");
    const other = await seedUser("usage-other");
    const now = new Date();
    const named = await seedChat(userId, "Trip plans");
    const untitled = await seedChat(userId, null);
    const gone = await seedChat(userId, "Deleted later");

    await charge(userId, named.runId, 5, now);
    await charge(userId, named.runId, 1, now, "title");
    await db.insert(toolCharge).values({
      runId: named.runId,
      userId,
      chargeKey: `usage-test:${crypto.randomUUID()}`,
      toolName: "searchWeb",
      operation: "tinyfish.search",
      units: 1,
      pricePerThousandNanoUsd: 0,
      costNanoUsd: 0,
      creditMarkupBps: 0,
      creditMicros: 2_000_000,
      createdAt: now,
    });
    await charge(userId, untitled.runId, 3, now);
    await charge(userId, gone.runId, 4, now);
    await charge(userId, null, 7, now, "dictation");
    // Outside the window, and someone else's: never counted.
    await charge(
      userId,
      named.runId,
      100,
      new Date(now.getTime() - 40 * 86_400_000),
    );
    await charge(other, null, 50, now, "dictation");
    // Deleting the chat deletes its run; the charge keeps no run.
    await db.delete(chat).where(eq(chat.id, gone.chatId));

    const usage = await getCreditUsage(userId, "UTC", now);
    expect(usage.days).toHaveLength(USAGE_DAYS);
    expect(usage.days.at(-1)).toEqual({
      day: today("UTC", now),
      creditMicros: 22_000_000,
    });
    expect(usage.days.slice(0, -1).every((day) => day.creditMicros === 0)).toBe(
      true,
    );
    expect(usage.totalMicros).toBe(22_000_000);
    expect(usage.sources).toEqual([
      {
        kind: "chat",
        chatId: named.chatId,
        title: "Trip plans",
        creditMicros: 8_000_000,
      },
      { kind: "dictation", creditMicros: 7_000_000 },
      { kind: "deleted", creditMicros: 4_000_000 },
      {
        kind: "chat",
        chatId: untitled.chatId,
        title: null,
        creditMicros: 3_000_000,
      },
    ]);
  });

  it("puts a charge on the user's own calendar day", async () => {
    const userId = await seedUser("usage-zone");
    const { runId } = await seedChat(userId, "Late night");
    // 20:00 UTC yesterday: yesterday in UTC and Los Angeles, already the
    // next day in Dhaka (UTC+6).
    const now = new Date();
    const at = new Date(now);
    at.setUTCHours(0, 0, 0, 0);
    at.setTime(at.getTime() - 4 * 3_600_000);
    await charge(userId, runId, 2, at);
    const seen = new Set<string>();
    for (const zone of ["UTC", "Asia/Dhaka", "America/Los_Angeles"]) {
      const usage = await getCreditUsage(userId, zone, now);
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(at);
      expect(usage.days.find((entry) => entry.creditMicros > 0)?.day).toBe(day);
      seen.add(day);
      expect(usage.days.at(-1)?.day).toBe(today(zone, now));
    }
    expect(seen.size).toBe(2);
  });

  it("falls back to UTC when Postgres does not know the zone", async () => {
    const userId = await seedUser("usage-unknown-zone");
    const { runId } = await seedChat(userId, "Somewhere");
    const now = new Date();
    await charge(userId, runId, 2, now);
    const usage = await getCreditUsage(userId, "Mars/Olympus_Mons", now);
    expect(usage).toEqual(await getCreditUsage(userId, "UTC", now));
    expect(usage.totalMicros).toBe(2_000_000);
  });

  it("is empty for a user with no charges", async () => {
    const userId = await seedUser("usage-empty");
    const usage = await getCreditUsage(userId, "Europe/Berlin");
    expect(usage.totalMicros).toBe(0);
    expect(usage.sources).toEqual([]);
    expect(usage.days).toHaveLength(USAGE_DAYS);
  });
});
