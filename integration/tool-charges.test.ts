import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FatalError } from "workflow";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolCharge } from "@/db/schema/chat";
import { readAppSettings } from "@/lib/admin/enforcement";
import { getTodaySpend } from "@/lib/ai/chat/data";
import { sumRunCalls } from "@/lib/ai/chat/usage-store";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Charging for tool requests against the real database: a recorded request
 * is a debit in the credit balance, counts toward the spend caps and the
 * run's totals, survives its chat, and a paid request is refused once the
 * credits are gone. A paid operation is added to the price list here, as a
 * project would add a provider.
 */

vi.mock("@/lib/ai/tools/tool-prices", async (original) => {
  const actual = await original<typeof import("@/lib/ai/tools/tool-prices")>();
  Object.assign(actual.TOOL_PRICES, {
    "acme.search": { label: "Acme", usdPerThousand: 5, unit: "request" },
  });
  return actual;
});

const { assertCanPay, recordToolCharge } = await import(
  "@/lib/ai/tools/tool-charge-store"
);
const { toolChargeOf } = await import("@/lib/ai/tools/tool-prices");
type Op = Parameters<typeof recordToolCharge>[1];
const ACME = "acme.search" as Op;

const id = () => crypto.randomUUID();
let userId: string;
let context: ToolContext;

async function seed(): Promise<ToolContext> {
  const [row] = await db
    .insert(user)
    .values({
      name: "Tool charges",
      email: uniqueEmail("tool-charges"),
      emailVerified: true,
    })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userId = row.id;
  const chatId = id();
  const userMessageId = id();
  const answerId = id();
  const runId = `wrun_test_${id()}`;
  await db.insert(chat).values({
    id: chatId,
    userId,
    title: "Charges",
    modelId: "claude-opus-5-5",
    effort: "medium",
  });
  await db.insert(message).values([
    {
      id: userMessageId,
      chatId,
      role: "user",
      parts: [{ type: "text", text: "Search" }],
      status: "completed",
    },
    {
      id: answerId,
      chatId,
      parentId: userMessageId,
      role: "assistant",
      parts: [],
      status: "streaming",
      runId,
    },
  ]);
  await db.insert(run).values({
    id: runId,
    chatId,
    userId,
    assistantMessageId: answerId,
    userMessageId,
    trigger: "submit",
    requestedModelId: "claude-opus-5-5",
    effort: "medium",
    status: "running",
    startedAt: new Date(),
  });
  return {
    userId,
    chatId,
    runId,
    messageId: answerId,
    toolCallId: "toolu_search",
    toolName: "searchWeb",
    attempt: 1,
    timeZone: null,
  };
}

beforeAll(async () => {
  context = await seed();
});

afterAll(async () => {
  await deleteUsersAndCalls([userId]);
  await closeDb();
});

describe("tool charges", () => {
  it("records a request once per step execution, priced and charged", async () => {
    const { creditMarkupBps } = await readAppSettings();
    const expected = toolChargeOf(ACME, 2, creditMarkupBps);
    expect(expected.costNanoUsd).toBe(10_000_000);
    const before = await getCreditBalance(userId);

    await recordToolCharge(context, ACME, 2);
    // The same execution again (a replayed step body) adds nothing.
    await recordToolCharge(context, ACME, 2);
    const rows = await db
      .select()
      .from(toolCharge)
      .where(eq(toolCharge.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      runId: context.runId,
      toolName: "searchWeb",
      operation: "acme.search",
      units: 2,
      pricePerThousandNanoUsd: 5_000_000_000,
      costNanoUsd: 10_000_000,
      creditMarkupBps,
      creditMicros: expected.creditMicros,
    });

    // A re-run of the step made the request again: charged again.
    await recordToolCharge({ ...context, attempt: 2 }, ACME, 2);
    const after = await readCreditBalance(userId);
    expect(after.usedMicros - before.usedMicros).toBe(
      2 * expected.creditMicros,
    );

    // Free requests are recorded and charge nothing.
    await recordToolCharge(context, "tinyfish.search");
    expect((await readCreditBalance(userId)).usedMicros).toBe(after.usedMicros);
  });

  it("counts toward the run's totals and today's spend", async () => {
    const totals = await sumRunCalls(context.runId);
    expect(totals.costNanoUsd).toBe(20_000_000);
    expect(totals.modelCalls).toBe(0);
    // A title sum leaves the answer's tools out.
    expect((await sumRunCalls(context.runId, "title")).costNanoUsd).toBe(0);
    const today = await getTodaySpend({ userId });
    expect(today.spentNanoUsd).toBe(20_000_000);
  });

  it("refuses a paid request once the credits are gone, never a free one", async () => {
    const { remainingMicros } = await getCreditBalance(userId);
    await db.insert(toolCharge).values({
      runId: context.runId,
      userId,
      chargeKey: `test:${id()}`,
      toolName: "searchWeb",
      operation: "acme.search",
      units: 1,
      pricePerThousandNanoUsd: 0,
      costNanoUsd: 0,
      creditMarkupBps: 0,
      creditMicros: remainingMicros + 1,
    });
    const refusal = await assertCanPay(context, ACME).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refusal).toBeInstanceOf(FatalError);
    expect(String(refusal)).toContain("out-of-credits");
    await expect(
      assertCanPay(context, "tinyfish.search"),
    ).resolves.toBeUndefined();
    // An admin's run is exempt.
    await db
      .update(run)
      .set({ creditExempt: true })
      .where(eq(run.id, context.runId));
    await expect(assertCanPay(context, ACME)).resolves.toBeUndefined();
  });

  it("outlives its chat, still counted", async () => {
    const before = await readCreditBalance(userId);
    await db.delete(chat).where(eq(chat.id, context.chatId));
    const rows = await db
      .select({ runId: toolCharge.runId })
      .from(toolCharge)
      .where(eq(toolCharge.userId, userId));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((row) => row.runId === null)).toBe(true);
    expect(await readCreditBalance(userId)).toEqual(before);
  });
});
