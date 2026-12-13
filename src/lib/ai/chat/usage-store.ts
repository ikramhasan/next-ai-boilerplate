import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { modelCall, run } from "@/db/schema/chat";
import { calculateCost, type UsageInput } from "@/lib/ai/pricing/cost";
import { getModelPrice } from "@/lib/ai/pricing/prices";
import type { ModelCallRecord } from "./meter";
import type { ModelFinishPart } from "./model-types";

/*
 * Usage bookkeeping. `model_call` holds one row per billed provider call;
 * `run` totals are always recomputed from those rows (never incremented),
 * so replays and re-runs cannot double count.
 */

/** Provider usage (LanguageModelV4) -> the cost calculator's input. */
function toUsageInput(usage: ModelFinishPart["usage"]): UsageInput {
  return {
    inputTokens: usage.inputTokens.total,
    inputTokenDetails: {
      noCacheTokens: usage.inputTokens.noCache,
      cacheReadTokens: usage.inputTokens.cacheRead,
      cacheWriteTokens: usage.inputTokens.cacheWrite,
    },
    outputTokens: usage.outputTokens.total,
    outputTokenDetails: {
      textTokens: usage.outputTokens.text,
      reasoningTokens: usage.outputTokens.reasoning,
    },
    raw: usage.raw,
  };
}

/**
 * The run row is inserted by the route right after the workflow starts; a
 * very fast first call can finish before that. Wait for it (bounded) so the
 * foreign key holds, rather than losing the usage.
 */
export async function waitForRun(runId: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await db
      .select({ id: run.id })
      .from(run)
      .where(eq(run.id, runId));
    if (row) {
      return;
    }
    if (Date.now() > deadline) {
      throw new Error(`Run ${runId} has no row.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

export async function insertModelCall(
  record: ModelCallRecord & { runId: string; stepId: string; attempt: number },
): Promise<{ costNanoUsd: number | null }> {
  const usage = toUsageInput(record.finish.usage);
  const price = await getModelPrice(record.servedModelId);
  const priced = calculateCost({
    modelId: record.servedModelId,
    usage,
    price,
  });
  const { tokens, cost } = priced;
  await waitForRun(record.runId);
  await db
    .insert(modelCall)
    .values({
      runId: record.runId,
      userId: record.spec.userId,
      callKey: `${record.runId}:${record.stepId}:${record.attempt}`,
      stepId: record.stepId,
      attempt: record.attempt,
      purpose: record.spec.purpose,
      requestedModelId: record.spec.modelId,
      servedModelId: record.servedModelId,
      finishReason: record.finish.finishReason.unified,
      rawFinishReason: record.finish.finishReason.raw ?? null,
      providerResponseId: record.responseId ?? null,
      providerRequestId: record.requestId ?? null,
      inputTokens: tokens.input,
      inputNoCacheTokens: tokens.inputNoCache,
      cacheReadTokens: tokens.cacheRead,
      cacheWriteTokens: tokens.cacheWrite,
      cacheWrite5mTokens: tokens.cacheWrite5m,
      cacheWrite1hTokens: tokens.cacheWrite1h,
      outputTokens: tokens.output,
      reasoningTokens: tokens.reasoning,
      totalTokens: tokens.total,
      costInputNoCacheNanoUsd: cost?.inputNoCache ?? null,
      costCacheReadNanoUsd: cost?.cacheRead ?? null,
      costCacheWriteNanoUsd: cost?.cacheWrite ?? null,
      costOutputNanoUsd: cost?.output ?? null,
      costNanoUsd: cost?.total ?? null,
      price: priced.price as unknown as Record<string, unknown> | null,
      unpricedReason: priced.unpricedReason,
      warnings: priced.warnings,
      latencyMs: record.finishedAt - record.startedAt,
      timeToFirstTokenMs:
        record.firstOutputAt === undefined
          ? null
          : record.firstOutputAt - record.startedAt,
      rawUsage: record.finish.usage.raw ?? null,
      providerMetadata: record.finish.providerMetadata ?? null,
      startedAt: new Date(record.startedAt),
      finishedAt: new Date(record.finishedAt),
    })
    .onConflictDoNothing({ target: modelCall.callKey });
  return { costNanoUsd: cost?.total ?? null };
}

/**
 * Flag the call whose output an agent step kept (from `onStepEnd`), matched
 * by the provider's response id.
 */
export async function markCallKept(input: {
  runId: string;
  responseId: string | undefined;
  stepNumber: number;
}): Promise<void> {
  if (!input.responseId) {
    return;
  }
  await db
    .update(modelCall)
    .set({ kept: true, stepNumber: input.stepNumber })
    .where(
      and(
        eq(modelCall.runId, input.runId),
        eq(modelCall.providerResponseId, input.responseId),
      ),
    );
}

export interface RunTotals {
  inputTokens: number;
  inputNoCacheTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  costNanoUsd: number;
  modelCalls: number;
  unpricedCalls: number;
  /** Served model of the latest call. */
  lastServedModelId: string | null;
  /** Earliest first token of any call (epoch ms). */
  firstTokenAt: number | null;
}

/** Sum the run's billed calls (of one purpose, or all). */
export async function sumRunCalls(
  runId: string,
  purpose?: "chat" | "title",
): Promise<RunTotals> {
  const where = purpose
    ? and(eq(modelCall.runId, runId), eq(modelCall.purpose, purpose))
    : eq(modelCall.runId, runId);
  const [totals] = await db
    .select({
      inputTokens: sql<string>`coalesce(sum(${modelCall.inputTokens}), 0)`,
      inputNoCacheTokens: sql<string>`coalesce(sum(${modelCall.inputNoCacheTokens}), 0)`,
      cacheReadTokens: sql<string>`coalesce(sum(${modelCall.cacheReadTokens}), 0)`,
      cacheWriteTokens: sql<string>`coalesce(sum(${modelCall.cacheWriteTokens}), 0)`,
      outputTokens: sql<string>`coalesce(sum(${modelCall.outputTokens}), 0)`,
      reasoningTokens: sql<string>`coalesce(sum(${modelCall.reasoningTokens}), 0)`,
      totalTokens: sql<string>`coalesce(sum(${modelCall.totalTokens}), 0)`,
      costNanoUsd: sql<string>`coalesce(sum(${modelCall.costNanoUsd}), 0)`,
      modelCalls: sql<string>`count(*)`,
      unpricedCalls: sql<string>`count(*) filter (where ${modelCall.costNanoUsd} is null)`,
      firstTokenAt: sql<
        string | null
      >`min(extract(epoch from ${modelCall.startedAt}) * 1000 + ${modelCall.timeToFirstTokenMs})`,
    })
    .from(modelCall)
    .where(where);
  const [last] = await db
    .select({ servedModelId: modelCall.servedModelId })
    .from(modelCall)
    .where(where)
    .orderBy(sql`${modelCall.finishedAt} desc`)
    .limit(1);
  return {
    inputTokens: Number(totals?.inputTokens ?? 0),
    inputNoCacheTokens: Number(totals?.inputNoCacheTokens ?? 0),
    cacheReadTokens: Number(totals?.cacheReadTokens ?? 0),
    cacheWriteTokens: Number(totals?.cacheWriteTokens ?? 0),
    outputTokens: Number(totals?.outputTokens ?? 0),
    reasoningTokens: Number(totals?.reasoningTokens ?? 0),
    totalTokens: Number(totals?.totalTokens ?? 0),
    costNanoUsd: Number(totals?.costNanoUsd ?? 0),
    modelCalls: Number(totals?.modelCalls ?? 0),
    unpricedCalls: Number(totals?.unpricedCalls ?? 0),
    lastServedModelId: last?.servedModelId ?? null,
    firstTokenAt:
      totals?.firstTokenAt == null
        ? null
        : Math.round(Number(totals.firstTokenAt)),
  };
}

/**
 * Write the run's totals from all its `model_call` rows (the answer and the
 * title: everything billed). Idempotent.
 */
export async function refreshRunTotals(runId: string): Promise<RunTotals> {
  const totals = await sumRunCalls(runId);
  await db
    .update(run)
    .set({
      inputTokens: totals.inputTokens,
      inputNoCacheTokens: totals.inputNoCacheTokens,
      cacheReadTokens: totals.cacheReadTokens,
      cacheWriteTokens: totals.cacheWriteTokens,
      outputTokens: totals.outputTokens,
      reasoningTokens: totals.reasoningTokens,
      totalTokens: totals.totalTokens,
      costNanoUsd: totals.costNanoUsd,
      modelCalls: totals.modelCalls,
      unpricedCalls: totals.unpricedCalls,
    })
    .where(eq(run.id, runId));
  return totals;
}
