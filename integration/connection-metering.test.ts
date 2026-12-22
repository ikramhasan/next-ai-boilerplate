import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb, db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat, message, run, toolCharge } from "@/db/schema/chat";
import { connectionMeter } from "@/db/schema/connection";
import { readAppSettings } from "@/lib/admin/enforcement";
import { sumRunCalls } from "@/lib/ai/chat/usage-store";
import { beforeAppCalls } from "@/lib/ai/tools/connection-gate";
import {
  multiExecuteOnce,
  sandboxOnce,
} from "@/lib/ai/tools/multi-execute-effect";
import type { ToolContext } from "@/lib/ai/tools/run-tool";
import { toolChargeOf } from "@/lib/ai/tools/tool-prices";
import { syncCatalogue } from "@/lib/connections/catalogue";
import {
  METER_CALL_MS,
  METER_GRACE_MS,
  METER_PASS_FAILURES,
  METER_RETRY_MAX_MS,
  METER_SANDBOX_EVERY_MS,
} from "@/lib/connections/limits";
import { settleDueMeters, settleRun } from "@/lib/connections/metering";
import { mockConnections } from "@/lib/connections/mock-backend";
import { getChatSessionId } from "@/lib/connections/sessions";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { deleteUsersAndCalls, uniqueEmail } from "./auth-harness";

/*
 * Charging for connected apps against the real database and the mock
 * Composio: every billed app call of a session, made by a batch or by code
 * in the sandbox, is charged once at its app's price, whoever reads the log
 * and however often, and a user with no credits runs no further batch.
 */

const userIds: string[] = [];
const id = () => crypto.randomUUID();

async function seed(label: string): Promise<ToolContext> {
  const [row] = await db
    .insert(user)
    .values({ name: label, email: uniqueEmail(label), emailVerified: true })
    .returning({ id: user.id });
  if (!row) {
    throw new Error("no user");
  }
  userIds.push(row.id);
  mockConnections.addAccount({ userId: row.id, toolkit: "gmail" });
  mockConnections.addAccount({ userId: row.id, toolkit: "googledocs" });
  const chatId = id();
  await db.insert(chat).values({
    id: chatId,
    userId: row.id,
    modelId: "claude-opus-5-6",
    effort: "medium",
  });
  return newRun(row.id, chatId);
}

async function newRun(userId: string, chatId: string): Promise<ToolContext> {
  const userMessageId = id();
  const answerId = id();
  const runId = `wrun_test_${id()}`;
  await db.insert(message).values([
    { id: userMessageId, chatId, role: "user", parts: [], status: "completed" },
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
    requestedModelId: "claude-opus-5-6",
    effort: "medium",
    status: "running",
    startedAt: new Date(),
  });
  return {
    userId,
    chatId,
    runId,
    messageId: answerId,
    toolCallId: `toolu_${id()}`,
    toolName: "COMPOSIO_MULTI_EXECUTE_TOOL",
    attempt: 1,
    timeZone: null,
  };
}

/** A batch as its step runs it. */
async function batch(
  context: ToolContext,
  slugs: string[],
  toolCallId = `toolu_${id()}`,
) {
  return multiExecuteOnce({
    userId: context.userId,
    chatId: context.chatId,
    toolCallId,
    beforeCall: () => beforeAppCalls(context, { sandbox: false }),
    args: { tools: slugs.map((slug) => ({ tool_slug: slug, arguments: {} })) },
  });
}

/** Sandbox code as its step runs it. */
async function code(context: ToolContext, code_to_execute: string) {
  return sandboxOnce(
    {
      ...context,
      toolCallId: `toolu_${id()}`,
      beforeCall: () => beforeAppCalls(context, { sandbox: true }),
    },
    "COMPOSIO_REMOTE_WORKBENCH",
    { code_to_execute },
  );
}

async function chargesOf(userId: string) {
  const rows = await db
    .select()
    .from(toolCharge)
    .where(eq(toolCharge.userId, userId));
  const units: Record<string, number> = {};
  for (const row of rows) {
    units[row.operation] = (units[row.operation] ?? 0) + row.units;
  }
  return units;
}

/** When everything started so far is over and its log complete. */
const later = (ms = 0) =>
  new Date(Date.now() + METER_CALL_MS + METER_GRACE_MS + 1000 + ms);

beforeAll(async () => {
  await syncCatalogue();
});

beforeEach(async () => {
  mockConnections.reset();
  // Sessions of the test before are nobody's business in this one.
  await db.delete(connectionMeter).where(eq(connectionMeter.source, "mock"));
});

afterAll(async () => {
  await deleteUsersAndCalls(userIds);
  await closeDb();
});

describe("connection metering", () => {
  it("charges a batch's calls once, each at its app's price", async () => {
    const context = await seed("meter-batch");
    const before = await getCreditBalance(context.userId);
    await batch(context, [
      "GMAIL_SEND_EMAIL",
      "GMAIL_FETCH_EMAILS",
      "GOOGLEDOCS_SEARCH_DOCUMENTS",
      "HACKERNEWS_GET_FRONTPAGE",
      // Not connected: it fails, and a failed call is not billed.
      "SLACK_SEND_MESSAGE",
    ]);
    // Twice at once, and once more: still one charge a call.
    await Promise.all([settleRun(context.runId), settleRun(context.runId)]);
    await settleRun(context.runId);
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 2,
      "composio.app": 1,
      "composio.app-own-key": 1,
    });
    // $0.002 × 2 + $0.0005 + $0.0003.
    const totals = await sumRunCalls(context.runId, "answer");
    expect(totals.costNanoUsd).toBe(4_800_000);
    const { creditMarkupBps } = await readAppSettings();
    const credits =
      2 *
        toolChargeOf("composio.app-popular", 1, creditMarkupBps).creditMicros +
      toolChargeOf("composio.app", 1, creditMarkupBps).creditMicros +
      toolChargeOf("composio.app-own-key", 1, creditMarkupBps).creditMicros;
    expect(totals.creditMicros).toBe(credits);
    const after = await readCreditBalance(context.userId);
    expect(before.remainingMicros - after.remainingMicros).toBe(credits);
  });

  it("charges the calls and the model tokens of sandbox code", async () => {
    const context = await seed("meter-sandbox");
    const script = `for _ in range(1):
    run_composio_tool("GMAIL_FETCH_EMAILS", {})
    run_composio_tool("GOOGLEDOCS_SEARCH_DOCUMENTS", {})
    invoke_llm("Summarise")`;
    await code(context, script);
    await Promise.all([settleRun(context.runId), settleRun(context.runId)]);
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 1,
      "composio.app": 1,
      "composio.sandbox-tokens": 1000,
    });
    // The next script's tokens add to the session's total: only the new ones.
    await code(context, 'invoke_llm("Again")');
    await settleRun(context.runId);
    expect((await chargesOf(context.userId))["composio.sandbox-tokens"]).toBe(
      2000,
    );
  });

  it("refuses the next batch once the calls before used up the credits", async () => {
    const context = await seed("meter-credits");
    const { remainingMicros } = await getCreditBalance(context.userId);
    await db.insert(toolCharge).values({
      runId: context.runId,
      userId: context.userId,
      chargeKey: `test:${id()}`,
      toolName: "test",
      operation: "test",
      units: 1,
      pricePerThousandNanoUsd: 0,
      costNanoUsd: 0,
      creditMarkupBps: 0,
      creditMicros: remainingMicros - 1,
    });
    // One micro-credit left: this one runs, and its charge is found before
    // the next, with no answer ending in between.
    await batch(context, ["GMAIL_FETCH_EMAILS"]);
    await expect(batch(context, ["GMAIL_FETCH_EMAILS"])).rejects.toThrow(
      "out-of-credits",
    );
    await expect(code(context, "print(42)")).rejects.toThrow("out-of-credits");
    expect(mockConnections.executedTools()).toEqual(["GMAIL_FETCH_EMAILS"]);
    // An admin's run is metered, never refused.
    await db
      .update(run)
      .set({ creditExempt: true })
      .where(eq(run.id, context.runId));
    await batch(context, ["GMAIL_FETCH_EMAILS"]);
    await settleRun(context.runId);
    expect((await chargesOf(context.userId))["composio.app-popular"]).toBe(2);
  });

  it("returns the recorded result of a write when the credits are gone", async () => {
    const context = await seed("meter-replay");
    const { remainingMicros } = await getCreditBalance(context.userId);
    const toolCallId = `toolu_${id()}`;
    const first = await batch(context, ["GMAIL_SEND_EMAIL"], toolCallId);
    await db.insert(toolCharge).values({
      runId: context.runId,
      userId: context.userId,
      chargeKey: `test:${id()}`,
      toolName: "test",
      operation: "test",
      units: 1,
      pricePerThousandNanoUsd: 0,
      costNanoUsd: 0,
      creditMarkupBps: 0,
      creditMicros: remainingMicros,
    });
    // The step runs again after a crash: the email went out, and it says so.
    expect(await batch(context, ["GMAIL_SEND_EMAIL"], toolCallId)).toEqual(
      first,
    );
    expect(mockConnections.executedTools()).toHaveLength(1);
  });

  it("keeps what it read of a long log when a later page fails", async () => {
    const context = await seed("meter-pages");
    const slugs = Array.from({ length: 25 }, () => "GMAIL_FETCH_EMAILS");
    await batch(context, slugs);
    mockConnections.setUsageFailure(new Error("down"), {
      laterPagesOnly: true,
    });
    await settleRun(context.runId);
    expect((await chargesOf(context.userId))["composio.app-popular"]).toBe(10);
    mockConnections.setUsageFailure(null);
    await settleRun(context.runId);
    expect((await chargesOf(context.userId))["composio.app-popular"]).toBe(25);
  });

  it("stops a pass after a few failures in a row", async () => {
    for (let i = 0; i <= METER_PASS_FAILURES; i++) {
      await batch(await seed(`meter-down-${i}`), ["GMAIL_FETCH_EMAILS"]);
    }
    mockConnections.setUsageFailure(new Error("down"));
    const reads = mockConnections.usageReads();
    expect(await settleDueMeters(later())).toBe(0);
    expect(mockConnections.usageReads() - reads).toBe(METER_PASS_FAILURES);
  });

  it("never deadlocks with a deletion of the chat", async () => {
    const context = await seed("meter-deadlock");
    await batch(context, ["GMAIL_FETCH_EMAILS"]);
    let settling: Promise<void> | undefined;
    await db.transaction(async (tx) => {
      // The deletion holds the run; the settle must wait without holding
      // the meter's row, which the deletion takes next.
      await tx
        .select()
        .from(run)
        .where(eq(run.id, context.runId))
        .for("update");
      settling = settleRun(context.runId);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx.delete(chat).where(eq(chat.id, context.chatId));
    });
    await settling;
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 1,
    });
  });

  it("charges a turn's calls to its own run, not the next one's", async () => {
    const first = await seed("meter-runs");
    await batch(first, ["GMAIL_FETCH_EMAILS"]);
    const second = await newRun(first.userId, first.chatId);
    await batch(second, ["GOOGLEDOCS_SEARCH_DOCUMENTS"]);
    await settleRun(second.runId);
    expect((await sumRunCalls(first.runId)).costNanoUsd).toBe(2_000_000);
    expect((await sumRunCalls(second.runId)).costNanoUsd).toBe(500_000);
  });

  it("an outage never fails the answer; the scheduler charges it later", async () => {
    const context = await seed("meter-outage");
    await batch(context, ["GMAIL_FETCH_EMAILS"]);
    mockConnections.setUsageFailure(new Error("down"));
    await settleRun(context.runId);
    expect(await chargesOf(context.userId)).toEqual({});
    // Not before the call is certainly over.
    expect(await settleDueMeters()).toBe(0);
    expect(await settleDueMeters(later())).toBe(0);
    mockConnections.setUsageFailure(null);
    // It failed: not asked about again at once, then it is.
    const reads = mockConnections.usageReads();
    expect(await settleDueMeters(later())).toBe(0);
    expect(mockConnections.usageReads()).toBe(reads);
    expect(await settleDueMeters(later(METER_RETRY_MAX_MS))).toBe(1);
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 1,
    });
    // The run's stored totals follow.
    const [row] = await db
      .select({ costNanoUsd: run.costNanoUsd })
      .from(run)
      .where(eq(run.id, context.runId));
    expect(row?.costNanoUsd).toBe(2_000_000);
  });

  it("charges calls whose chat, then whose account, was deleted", async () => {
    const context = await seed("meter-deleted");
    await getCreditBalance(context.userId);
    await batch(context, ["GMAIL_FETCH_EMAILS"]);
    await db.delete(chat).where(eq(chat.id, context.chatId));
    expect(await settleDueMeters(later())).toBe(1);
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 1,
    });

    const gone = await seed("meter-deleted-account");
    await batch(gone, ["GMAIL_FETCH_EMAILS"]);
    const session = await getChatSessionId(gone.userId, gone.chatId);
    await db.delete(user).where(eq(user.id, gone.userId));
    expect(await settleDueMeters(later())).toBeGreaterThan(0);
    const rows = await db
      .select()
      .from(toolCharge)
      .where(eq(toolCharge.toolName, "connections"));
    const orphan = rows.filter((row) => row.chargeKey.includes(session));
    expect(orphan).toMatchObject([{ userId: null, runId: null, units: 1 }]);
    await db.delete(toolCharge).where(
      inArray(
        toolCharge.id,
        orphan.map((row) => row.id),
      ),
    );
  });

  it("finds what code left running in a sandbox did afterwards", async () => {
    const context = await seed("meter-background");
    await code(context, "print(42)");
    await settleRun(context.runId);
    const session = await getChatSessionId(context.userId, context.chatId);
    // As if read when the call was over: nothing is due for a while.
    await db
      .update(connectionMeter)
      .set({
        activeUntil: new Date(Date.now() - 2 * METER_GRACE_MS),
        meteredThrough: new Date(),
      })
      .where(eq(connectionMeter.composioSessionId, session));
    mockConnections.addAppCall(session, "gmail");
    expect(await settleDueMeters()).toBe(0);
    expect(
      await settleDueMeters(
        new Date(Date.now() + METER_SANDBOX_EVERY_MS + 1000),
      ),
    ).toBe(1);
    expect(await chargesOf(context.userId)).toEqual({
      "composio.app-popular": 1,
    });
  });
});
