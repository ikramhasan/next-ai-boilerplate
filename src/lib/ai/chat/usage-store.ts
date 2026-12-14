import "server-only";
import { and, asc, eq, lt, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { modelCall, run } from "@/db/schema/chat";
import { isUserBanned } from "@/lib/admin/enforcement";
import { calculateCost, type UsageInput } from "@/lib/ai/pricing/cost";
import { getModelPrice } from "@/lib/ai/pricing/prices";
import type { ChatModelSpec } from "./model";
import type { ModelFinishPart } from "./model-types";

/*
 * Usage bookkeeping. `model_call` holds one row per provider call (see its
 * schema for the `started` -> `completed` | `interrupted` life cycle); `run`
 * totals are always recomputed from those rows (never incremented), so
 * replays and re-runs cannot double count.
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

function numberAt(value: unknown, key: string): number {
  const found =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)[key]
      : undefined;
  return typeof found === "number" && Number.isFinite(found) ? found : 0;
}

/**
 * Anthropic's `message_start` usage (the input side, final once the
 * response starts) -> the cost calculator's input. Output is unknown here
 * and counted as zero; the raw object keeps only what prices the input.
 */
function toPartialUsageInput(raw: unknown): UsageInput {
  const noCache = numberAt(raw, "input_tokens");
  const cacheRead = numberAt(raw, "cache_read_input_tokens");
  const cacheWrite = numberAt(raw, "cache_creation_input_tokens");
  const source = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const kept: Record<string, unknown> = {};
  for (const key of ["cache_creation", "speed", "inference_geo"]) {
    if (source[key] !== undefined) {
      kept[key] = source[key];
    }
  }
  return {
    inputTokens: noCache + cacheRead + cacheWrite,
    inputTokenDetails: {
      noCacheTokens: noCache,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
    },
    outputTokens: 0,
    raw: kept,
  };
}

/** Token and cost columns of a call, priced with the served model's price. */
async function priceColumns(servedModelId: string, usage: UsageInput) {
  const price = await getModelPrice(servedModelId);
  const priced = calculateCost({ modelId: servedModelId, usage, price });
  const { tokens, cost } = priced;
  return {
    columns: {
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
    },
    costNanoUsd: cost?.total ?? null,
  };
}

export interface RunOwnership {
  userId: string;
  chatId: string;
  assistantMessageId: string;
}

/**
 * The run row is inserted by the route right after the workflow starts; a
 * very fast first call can start before that. Wait for it (bounded) so the
 * foreign key holds, rather than losing the usage.
 *
 * It is also what ties a run to its owner: only `POST /api/chat` writes run
 * rows, after its session, rate, spend and concurrency checks. A run without
 * one (started any other way) fails here before it calls a model, runs a
 * tool or saves anything, and one whose row names another user, chat or
 * message than its input fails at once (`expected`).
 */
export async function waitForRun(
  runId: string,
  expected: Partial<RunOwnership> = {},
  timeoutMs = 15_000,
): Promise<RunOwnership> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [row] = await db
      .select({
        userId: run.userId,
        chatId: run.chatId,
        assistantMessageId: run.assistantMessageId,
      })
      .from(run)
      .where(eq(run.id, runId));
    if (row) {
      for (const [key, value] of Object.entries(expected)) {
        if (row[key as keyof RunOwnership] !== value) {
          throw new Error(`Run ${runId} does not match its row (${key}).`);
        }
      }
      return row;
    }
    if (Date.now() > deadline) {
      throw new Error(`Run ${runId} has no row.`);
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/**
 * `waitForRun`, for a step about to spend or act (a model call, a tool):
 * also fails when the run's owner has been banned since the run started,
 * so a run in flight stops calling the model. (Banning stops the user's
 * runs too; this covers a run the stop did not reach.) Saving the turn's
 * end uses plain `waitForRun`, so the partial answer is still stored.
 */
export async function waitForActiveRun(
  runId: string,
  expected: Partial<RunOwnership> = {},
): Promise<RunOwnership> {
  const owner = await waitForRun(runId, expected);
  if (await isUserBanned(owner.userId)) {
    throw new Error(`Run ${runId} belongs to a suspended account.`);
  }
  return owner;
}

export interface CallIdentity {
  runId: string;
  stepId: string;
  attempt: number;
}

function callKeyOf(identity: CallIdentity): string {
  return `${identity.runId}:${identity.stepId}:${identity.attempt}`;
}

/**
 * Before the request is sent: a `started` row for this step execution. An
 * earlier execution of the same step that is still `started` died with its
 * process (this is the re-run), so it becomes `interrupted`.
 */
export async function startModelCall(input: {
  identity: CallIdentity;
  spec: ChatModelSpec;
  startedAt: number;
}): Promise<string> {
  const { identity, spec } = input;
  const callKey = callKeyOf(identity);
  const startedAt = new Date(input.startedAt);
  // The model is called only for a recorded run of the spec's user, while
  // that account is not suspended.
  await waitForActiveRun(identity.runId, { userId: spec.userId });
  await db
    .update(modelCall)
    .set({ status: "interrupted", finishedAt: startedAt })
    .where(
      and(
        eq(modelCall.runId, identity.runId),
        eq(modelCall.stepId, identity.stepId),
        lt(modelCall.attempt, identity.attempt),
        eq(modelCall.status, "started"),
      ),
    );
  await db
    .insert(modelCall)
    .values({
      runId: identity.runId,
      userId: spec.userId,
      callKey,
      stepId: identity.stepId,
      attempt: identity.attempt,
      purpose: spec.purpose,
      status: "started",
      requestedModelId: spec.modelId,
      servedModelId: spec.modelId,
      startedAt,
    })
    // The AI SDK retries a refused request inside the same step execution:
    // same key, a fresh start. A completed row is never reopened.
    .onConflictDoUpdate({
      target: modelCall.callKey,
      set: { startedAt },
      setWhere: sql`${modelCall.status} = 'started'`,
    });
  return callKey;
}

/**
 * The response started (Anthropic's `message_start`): its input-side
 * token counts are final, so record them and their cost. If the call is cut
 * off later, this is what stays known.
 */
export async function recordResponseStart(input: {
  callKey: string;
  servedModelId: string;
  responseId: string | undefined;
  rawUsage: unknown;
}): Promise<void> {
  const { columns } = await priceColumns(
    input.servedModelId,
    toPartialUsageInput(input.rawUsage),
  );
  await db
    .update(modelCall)
    .set({
      ...columns,
      servedModelId: input.servedModelId,
      providerResponseId: input.responseId ?? null,
    })
    .where(
      and(
        eq(modelCall.callKey, input.callKey),
        eq(modelCall.status, "started"),
      ),
    );
}

export interface CallTiming {
  startedAt: number;
  firstOutputAt: number | undefined;
  finishedAt: number;
  reasoningMs: number[];
}

function timingColumns(timing: CallTiming) {
  return {
    finishedAt: new Date(timing.finishedAt),
    latencyMs: timing.finishedAt - timing.startedAt,
    timeToFirstTokenMs:
      timing.firstOutputAt === undefined
        ? null
        : timing.firstOutputAt - timing.startedAt,
    reasoningMs: timing.reasoningMs.length > 0 ? timing.reasoningMs : null,
  };
}

/** The provider reported the call's usage: every column becomes final. */
export async function completeModelCall(input: {
  callKey: string;
  finish: ModelFinishPart;
  servedModelId: string;
  responseId: string | undefined;
  requestId: string | undefined;
  timing: CallTiming;
}): Promise<{ costNanoUsd: number | null }> {
  const { columns, costNanoUsd } = await priceColumns(
    input.servedModelId,
    toUsageInput(input.finish.usage),
  );
  const values = {
    ...columns,
    ...timingColumns(input.timing),
    status: "completed" as const,
    servedModelId: input.servedModelId,
    finishReason: input.finish.finishReason.unified,
    rawFinishReason: input.finish.finishReason.raw ?? null,
    providerResponseId: input.responseId ?? null,
    providerRequestId: input.requestId ?? null,
    rawUsage: input.finish.usage.raw ?? null,
    providerMetadata: input.finish.providerMetadata ?? null,
  };
  await db
    .update(modelCall)
    .set(values)
    .where(eq(modelCall.callKey, input.callKey));
  return { costNanoUsd };
}

/**
 * Cut off before the provider reported usage (stop, stream error): the row
 * keeps what `recordResponseStart` knew and becomes `interrupted`. The run
 * may have ended first and marked it already (`interruptLeftoverCalls`);
 * the timing recorded here is still the better one.
 */
export async function interruptModelCall(input: {
  callKey: string;
  requestId: string | undefined;
  timing: CallTiming;
}): Promise<void> {
  await db
    .update(modelCall)
    .set({
      ...timingColumns(input.timing),
      status: "interrupted",
      providerRequestId: input.requestId ?? null,
    })
    .where(
      and(
        eq(modelCall.callKey, input.callKey),
        ne(modelCall.status, "completed"),
      ),
    );
}

/** The provider refused the request before starting it: nothing billed. */
export async function abandonModelCall(callKey: string): Promise<void> {
  await db
    .delete(modelCall)
    .where(
      and(eq(modelCall.callKey, callKey), eq(modelCall.status, "started")),
    );
}

/**
 * When a run ends nothing of it is still calling the model, so a chat call
 * still `started` lost its process (and was not re-run): `interrupted`.
 */
export async function interruptLeftoverCalls(runId: string): Promise<void> {
  await db
    .update(modelCall)
    .set({ status: "interrupted", finishedAt: sql`now()` })
    .where(
      and(
        eq(modelCall.runId, runId),
        eq(modelCall.purpose, "chat"),
        eq(modelCall.status, "started"),
      ),
    );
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
  /** Calls cut off before reporting usage (their output is unknown). */
  interruptedCalls: number;
  /** Served model of the latest call. */
  lastServedModelId: string | null;
  /** Earliest first token of any call (epoch ms). */
  firstTokenAt: number | null;
}

/**
 * Sum the run's calls (of one purpose, or all). Every call counts, with
 * what is known of it: an interrupted call adds its input side.
 */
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
      interruptedCalls: sql<string>`count(*) filter (where ${modelCall.status} = 'interrupted')`,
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
    .orderBy(
      sql`${modelCall.status} = 'completed' desc, ${modelCall.finishedAt} desc nulls last`,
    )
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
    interruptedCalls: Number(totals?.interruptedCalls ?? 0),
    lastServedModelId: last?.servedModelId ?? null,
    firstTokenAt:
      totals?.firstTokenAt == null
        ? null
        : Math.round(Number(totals.firstTokenAt)),
  };
}

/** What the message shows of its chat calls besides the sums. */
export interface MessageCallFacts {
  /**
   * Tokens in the context window after the last completed call: its whole
   * input plus its visible output (Anthropic drops earlier turns' thinking
   * from the context). Null when no call completed.
   */
  contextTokens: number | null;
  /**
   * How long each reasoning block took, in the order the message shows
   * them: the calls whose output the message kept, plus the call a stop cut
   * off (its partial output stays in the message).
   */
  reasoningMs: number[];
}

export async function messageCallFacts(
  runId: string,
  stopped: boolean,
): Promise<MessageCallFacts> {
  const calls = await db
    .select({
      status: modelCall.status,
      kept: modelCall.kept,
      inputTokens: modelCall.inputTokens,
      outputTokens: modelCall.outputTokens,
      reasoningTokens: modelCall.reasoningTokens,
      reasoningMs: modelCall.reasoningMs,
    })
    .from(modelCall)
    .where(and(eq(modelCall.runId, runId), eq(modelCall.purpose, "chat")))
    .orderBy(asc(modelCall.startedAt));
  const lastCompleted = calls.findLast((call) => call.status === "completed");
  const last = calls.at(-1);
  const shown = calls.filter(
    (call) =>
      call.kept || (stopped && call === last && call.status === "interrupted"),
  );
  return {
    contextTokens: lastCompleted
      ? lastCompleted.inputTokens +
        lastCompleted.outputTokens -
        (lastCompleted.reasoningTokens ?? 0)
      : null,
    reasoningMs: shown.flatMap((call) => call.reasoningMs ?? []),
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
