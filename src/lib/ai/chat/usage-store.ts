import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  inArray,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { FatalError } from "workflow";
import { db } from "@/db/client";
import { modelCall, run, toolCharge } from "@/db/schema/chat";
import { isUserBanned, readAppSettings } from "@/lib/admin/enforcement";
import {
  COMPACTION_TIMEOUT_MS,
  DEFAULT_CREDIT_MARKUP_BPS,
  PROMPT_CACHE_WARM_MS,
} from "@/lib/ai/limits";
import { MODEL_IDS, TITLE_MODEL_ID } from "@/lib/ai/models";
import {
  type AppliedPrice,
  type CostBreakdown,
  calculateCost,
  type UsageInput,
} from "@/lib/ai/pricing/cost";
import { getModelPrice } from "@/lib/ai/pricing/prices";
import { reportGeneration } from "@/lib/analytics/ai";
import { getCreditBalance } from "@/lib/credits/balance";
import {
  chargeMicros,
  estimateStoppedOutputTokens,
  type StoppedOutput,
} from "@/lib/credits/math";
import { portableErrorMessage } from "./errors";
import type { ChatModelSpec } from "./model";
import type { ModelFinishPart } from "./model-types";
import { withCompactionCache } from "./usage-iterations";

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

/** `calculateCost` with a model's current price, or null when unpriced. */
async function costAt(
  modelId: string,
  usage: UsageInput,
): Promise<CostBreakdown | null> {
  const price = await getModelPrice(modelId);
  return calculateCost({ modelId, usage, price }).cost;
}

/** The same usage, priced at standard speed (for a missing fast price). */
function atStandardSpeed(usage: UsageInput): UsageInput {
  const raw =
    typeof usage.raw === "object" && usage.raw !== null ? usage.raw : {};
  return { ...usage, raw: { ...raw, speed: "standard" } };
}

/**
 * What an unpriced call (the served model has no price) is charged on, so
 * it is never free: the requested model's price when known, else the
 * dearest of the models the app offers (the price book has no list of its
 * own). A fast-mode call whose fast price is unknown falls back to standard
 * rates last. Null only when no model has a price at all (no database rows
 * and no snapshot).
 */
async function fallbackCost(
  requestedModelId: string,
  servedModelId: string,
  usage: UsageInput,
): Promise<CostBreakdown | null> {
  if (requestedModelId !== servedModelId) {
    const requested = await costAt(requestedModelId, usage);
    if (requested) {
      return requested;
    }
  }
  for (const candidate of [usage, atStandardSpeed(usage)]) {
    const costs = await Promise.all(
      [...new Set([...MODEL_IDS, TITLE_MODEL_ID])].map((id) =>
        costAt(id, candidate),
      ),
    );
    const dearest = costs
      .filter((cost): cost is CostBreakdown => cost !== null)
      .sort((a, b) => b.total - a.total)[0];
    if (dearest) {
      return dearest;
    }
  }
  log.error(
    `[credits] no price for ${servedModelId} or any fallback; the call is charged nothing`,
  );
  return null;
}

/** What a call row's charge is computed from. */
interface ChargeBasis {
  costNanoUsd: number | null;
  estimatedCostNanoUsd: number | null;
  /** The markup frozen on the row (null: started before credits). */
  markupBps: number | null;
}

/** The credit columns for a charge basis. */
function creditColumns(basis: ChargeBasis) {
  return {
    estimatedCostNanoUsd: basis.estimatedCostNanoUsd,
    creditMicros: chargeMicros(
      (basis.costNanoUsd ?? 0) + (basis.estimatedCostNanoUsd ?? 0),
      basis.markupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
    ),
  };
}

/** The frozen facts of a call row its charge depends on. */
async function chargeFacts(callKey: string) {
  const [row] = await db
    .select({
      requestedModelId: modelCall.requestedModelId,
      markupBps: modelCall.creditMarkupBps,
    })
    .from(modelCall)
    .where(eq(modelCall.callKey, callKey));
  return row ?? null;
}

/**
 * Token, cost and credit columns of a call, priced with the served model's
 * price (or, when it has none, charged on `fallbackCost`).
 */
async function priceColumns(
  servedModelId: string,
  usage: UsageInput,
  facts: { requestedModelId: string; markupBps: number | null },
) {
  const price = await getModelPrice(servedModelId);
  const priced = calculateCost({ modelId: servedModelId, usage, price });
  const { tokens, cost } = priced;
  const fallback = cost
    ? null
    : await fallbackCost(facts.requestedModelId, servedModelId, usage);
  const credits = creditColumns({
    costNanoUsd: cost?.total ?? null,
    estimatedCostNanoUsd: fallback?.total ?? null,
    markupBps: facts.markupBps,
  });
  return {
    creditMicros: credits.creditMicros,
    columns: {
      ...credits,
      estimatedOutputTokens: null,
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

/** Whether the run's owner may not start another model call for it. */
async function outOfCredits(runId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ exempt: run.creditExempt })
    .from(run)
    .where(eq(run.id, runId));
  if (row?.exempt) {
    return false;
  }
  return (await getCreditBalance(userId)).remainingMicros <= 0;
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
 *
 * With `needsCredits` (an answer's model call) it also fails when the
 * owner has no credits left and the run is not exempt (an admin's), so a
 * run in flight stops before its next model call: overdraft is bounded by
 * the call already running. That failure is a `FatalError` (never retried)
 * carrying the `out-of-credits` kind, so the turn ends with that error and
 * keeps its partial answer. A tool that costs credits asks for it too
 * (`assertCanPay`); free tools and the title call are not blocked.
 */
export async function waitForActiveRun(
  runId: string,
  expected: Partial<RunOwnership> = {},
  { needsCredits = false }: { needsCredits?: boolean } = {},
): Promise<RunOwnership> {
  const owner = await waitForRun(runId, expected);
  if (await isUserBanned(owner.userId)) {
    throw new Error(`Run ${runId} belongs to a suspended account.`);
  }
  if (needsCredits && (await outOfCredits(runId, owner.userId))) {
    throw new FatalError(
      portableErrorMessage(
        "out-of-credits",
        `Run ${runId}: the account has no credits left.`,
      ),
    );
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
 *
 * A summary's row carries its estimated input's charge from the start: the
 * provider reports nothing until it ends, minutes later, and a stop lets go
 * of the turn while the summary is still being written. Uncharged, one
 * large conversation after another could be summarized on the same credits.
 */
export async function startModelCall(input: {
  identity: CallIdentity;
  spec: ChatModelSpec;
  startedAt: number;
  estimatedInputTokens?: number;
}): Promise<string> {
  const { identity, spec } = input;
  const callKey = callKeyOf(identity);
  const startedAt = new Date(input.startedAt);
  // The model is called only for a recorded run of the spec's user, while
  // that account is not suspended and (for an answer, and the summary it
  // starts from) has credits left.
  await waitForActiveRun(
    identity.runId,
    { userId: spec.userId },
    { needsCredits: spec.purpose !== "title" },
  );
  // The markup in force now is frozen on the row: a later change of the
  // setting never reprices this call.
  const { creditMarkupBps } = await readAppSettings();
  const reserved =
    spec.purpose === "compaction"
      ? await interruptedEstimate(
          { ...NOTHING_REPORTED, ...modelsOf(spec) },
          { outputTokens: 0, input: { noCache: input.estimatedInputTokens } },
        )
      : null;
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
      creditMarkupBps,
      ...creditColumns({
        costNanoUsd: null,
        estimatedCostNanoUsd: reserved,
        markupBps: creditMarkupBps,
      }),
      startedAt,
    })
    // The AI SDK retries a refused request inside the same step execution:
    // same key, a fresh start (the first markup stays). A completed row is
    // never reopened.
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
  const facts = await chargeFacts(input.callKey);
  if (!facts) {
    return;
  }
  const { columns } = await priceColumns(
    input.servedModelId,
    toPartialUsageInput(input.rawUsage),
    facts,
  );
  // No input reported yet (a summary's `message_start`): what the row was
  // charged when the call began stands.
  const { estimatedCostNanoUsd, creditMicros, ...reported } = columns;
  await db
    .update(modelCall)
    .set({
      ...reported,
      ...(columns.inputTokens > 0
        ? { estimatedCostNanoUsd, creditMicros }
        : {}),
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
}): Promise<{ costNanoUsd: number | null; creditMicros: number }> {
  const facts = await chargeFacts(input.callKey);
  if (!facts) {
    throw new Error(`Model call ${input.callKey} has no row.`);
  }
  const { columns, costNanoUsd, creditMicros } = await priceColumns(
    input.servedModelId,
    // A summary's cache reads and writes are billed too (the SDK leaves
    // them out of its sums).
    toUsageInput(withCompactionCache(input.finish.usage)),
    facts,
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
  reportGeneration(input.callKey);
  return { costNanoUsd, creditMicros };
}

/** What a call's row knows of its input and price. */
interface ReportedInput {
  costNanoUsd: number | null;
  inputNoCacheTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
  price: Record<string, unknown> | null;
}

/** A call the provider has said nothing about yet. */
const NOTHING_REPORTED: ReportedInput = {
  costNanoUsd: null,
  inputNoCacheTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
  price: null,
};

function modelsOf(spec: ChatModelSpec) {
  return { requestedModelId: spec.modelId, servedModelId: spec.modelId };
}

/** Input tokens the provider never reported, estimated. */
interface EstimatedInput {
  noCache?: number | undefined;
  cacheRead?: number;
}

/**
 * The estimated part of an interrupted call's charge basis: its output,
 * `outputTokens` estimated tokens at the served model's output rate (the
 * row's tier, speed and region), and its estimated `input` when none was
 * reported. When the row has no cost (nothing reported, or a served model
 * without a price), the whole call: at the served model's price, else at
 * `fallbackCost`.
 */
async function interruptedEstimate(
  row: ReportedInput & { servedModelId: string; requestedModelId: string },
  {
    outputTokens,
    input: { noCache = 0, cacheRead = 0 } = {},
  }: { outputTokens: number; input?: EstimatedInput },
): Promise<number | null> {
  const applied = row.price as Partial<AppliedPrice> | null;
  const usage: UsageInput = {
    inputTokenDetails: {
      noCacheTokens: row.inputNoCacheTokens + noCache,
      cacheReadTokens: row.cacheReadTokens + cacheRead,
      cacheWriteTokens: row.cacheWriteTokens,
    },
    outputTokens,
    raw: {
      cache_creation: {
        ephemeral_5m_input_tokens: row.cacheWrite5mTokens,
        ephemeral_1h_input_tokens: row.cacheWrite1hTokens,
      },
      ...(applied?.speed ? { speed: applied.speed } : {}),
      ...(applied?.inferenceGeo ? { inference_geo: applied.inferenceGeo } : {}),
    },
  };
  const cost =
    (await costAt(row.servedModelId, usage)) ??
    (await fallbackCost(row.requestedModelId, row.servedModelId, usage));
  if (!cost) {
    return null;
  }
  // The reported input is in `costNanoUsd` already, so the estimate adds the
  // output alone; estimated input means none was reported: all of it counts.
  return row.costNanoUsd !== null && noCache + cacheRead === 0
    ? cost.output
    : cost.total;
}

/**
 * How `tokens` of unreported input were probably billed: the part the
 * chat's last answer left in the provider's prompt cache at the cached
 * rate, the rest in full. Someone who stops a long conversation's answer at
 * once is not charged for reading all of it again. A summary's estimate is
 * always in full (`runCompaction` rarely reads the cache).
 */
async function unreportedInput(
  call: {
    runId: string | null;
    purpose: string;
    requestedModelId: string;
    startedAt: Date;
  },
  tokens: number,
): Promise<EstimatedInput> {
  if (tokens === 0 || call.purpose !== "chat" || !call.runId) {
    return { noCache: tokens };
  }
  const [previous] = await db
    .select({
      cached: sql<string>`${modelCall.inputTokens} + ${modelCall.outputTokens}`,
    })
    .from(modelCall)
    .innerJoin(run, eq(run.id, modelCall.runId))
    .where(
      and(
        sql`${run.chatId} = (select chat_id from run where id = ${call.runId})`,
        eq(modelCall.purpose, "chat"),
        eq(modelCall.status, "completed"),
        eq(modelCall.servedModelId, call.requestedModelId),
        lt(modelCall.startedAt, call.startedAt),
        gt(
          modelCall.startedAt,
          new Date(call.startedAt.getTime() - PROMPT_CACHE_WARM_MS),
        ),
      ),
    )
    .orderBy(desc(modelCall.startedAt))
    .limit(1);
  const cacheRead = Math.min(tokens, Number(previous?.cached ?? 0));
  return { noCache: tokens - cacheRead, cacheRead };
}

/**
 * Cut off before the provider reported usage (stop, stream error): the row
 * keeps what `recordResponseStart` knew and becomes `interrupted`. The run
 * may have ended first and marked it already (`interruptLeftoverCalls`);
 * the timing recorded here is still the better one.
 *
 * Anthropic bills the output generated until the cut, which the provider
 * never reported: `output` (the characters the meter saw and how long the
 * response streamed) is charged as estimated output tokens
 * (`estimateStoppedOutputTokens`), so stopping every answer near its end
 * does not make it cost only its input. Recomputed from the row plus these
 * facts each time, so a repeat charges the same.
 */
export async function interruptModelCall(input: {
  callKey: string;
  requestId: string | undefined;
  timing: CallTiming;
  output: StoppedOutput;
  /**
   * The call's estimated input: charged only when the provider reported none
   * before the cut (it may have read, and billed, the whole prompt).
   */
  estimatedInputTokens?: number;
}): Promise<void> {
  const [row] = await db
    .select({
      status: modelCall.status,
      runId: modelCall.runId,
      purpose: modelCall.purpose,
      startedAt: modelCall.startedAt,
      servedModelId: modelCall.servedModelId,
      requestedModelId: modelCall.requestedModelId,
      markupBps: modelCall.creditMarkupBps,
      costNanoUsd: modelCall.costNanoUsd,
      inputNoCacheTokens: modelCall.inputNoCacheTokens,
      cacheReadTokens: modelCall.cacheReadTokens,
      cacheWriteTokens: modelCall.cacheWriteTokens,
      cacheWrite5mTokens: modelCall.cacheWrite5mTokens,
      cacheWrite1hTokens: modelCall.cacheWrite1hTokens,
      price: modelCall.price,
    })
    .from(modelCall)
    .where(eq(modelCall.callKey, input.callKey));
  if (!row || row.status === "completed") {
    return;
  }
  const estimatedOutputTokens = estimateStoppedOutputTokens(input.output);
  const knownInput =
    row.inputNoCacheTokens + row.cacheReadTokens + row.cacheWriteTokens;
  const estimatedCostNanoUsd = await interruptedEstimate(row, {
    outputTokens: estimatedOutputTokens,
    input: await unreportedInput(
      row,
      knownInput === 0 ? (input.estimatedInputTokens ?? 0) : 0,
    ),
  });
  await db
    .update(modelCall)
    .set({
      ...timingColumns(input.timing),
      status: "interrupted",
      providerRequestId: input.requestId ?? null,
      estimatedOutputTokens,
      ...creditColumns({
        costNanoUsd: row.costNanoUsd,
        estimatedCostNanoUsd,
        markupBps: row.markupBps,
      }),
    })
    .where(
      and(
        eq(modelCall.callKey, input.callKey),
        ne(modelCall.status, "completed"),
      ),
    );
  reportGeneration(input.callKey);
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
 * When a run ends nothing of it is still calling the model, so an answer's
 * call (or its summary's) still `started` lost its process (and was not re-run): `interrupted`.
 * Such a call (like one `startModelCall` marks for a re-run) died with the
 * meter that counted its output, so it keeps only what
 * `recordResponseStart` charged: its streamed output goes uncharged.
 *
 * Except a summary the turn was stopped during: it goes on in the background
 * for as long as a summary may take, and its row stays `started`, which is
 * how `claimTurnStart` knows that it still runs. ("Compact now" ends its own
 * summary when it is stopped, so nothing of that run goes on.)
 */
export async function interruptLeftoverCalls(runId: string): Promise<void> {
  await db
    .update(modelCall)
    .set({ status: "interrupted", finishedAt: sql`now()` })
    .where(
      and(
        eq(modelCall.runId, runId),
        inArray(modelCall.purpose, ["chat", "compaction"]),
        eq(modelCall.status, "started"),
        or(
          ne(modelCall.purpose, "compaction"),
          lt(modelCall.startedAt, new Date(Date.now() - COMPACTION_TIMEOUT_MS)),
          exists(
            db
              .select({ id: run.id })
              .from(run)
              .where(and(eq(run.id, runId), eq(run.trigger, "compact"))),
          ),
        ),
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
  /** Model calls and, unless only titles were summed, tool requests. */
  costNanoUsd: number;
  /**
   * Micro-credits charged for the calls (`model_call.credit_micros`) and,
   * unless only titles were summed, the tools' requests (`tool_charge`).
   */
  creditMicros: number;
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
 * Which of a run's calls to sum: the answer's (its model calls, the summary
 * it started from, its tools' requests), the title's, or all of them.
 */
export type RunCallScope = "answer" | "title";

/**
 * A run's tool requests: what they cost and were charged (nothing for a sum
 * of titles alone: tools belong to the answer).
 */
async function sumRunToolCharges(runId: string, purpose?: RunCallScope) {
  if (purpose === "title") {
    return { costNanoUsd: 0, creditMicros: 0 };
  }
  const [row] = await db
    .select({
      costNanoUsd: sql<string>`coalesce(sum(${toolCharge.costNanoUsd}), 0)`,
      creditMicros: sql<string>`coalesce(sum(${toolCharge.creditMicros}), 0)`,
    })
    .from(toolCharge)
    .where(eq(toolCharge.runId, runId));
  return {
    costNanoUsd: Number(row?.costNanoUsd ?? 0),
    creditMicros: Number(row?.creditMicros ?? 0),
  };
}

/** The run's `model_call` rows in `scope` (all of them without one). */
function runCallsIn(runId: string, scope?: RunCallScope) {
  if (scope === undefined) {
    return eq(modelCall.runId, runId);
  }
  return and(
    eq(modelCall.runId, runId),
    scope === "title"
      ? eq(modelCall.purpose, "title")
      : ne(modelCall.purpose, "title"),
  );
}

/**
 * Sum the run's calls (the answer's, the title's, or all). Every call
 * counts, with what is known of it: an interrupted call adds its input
 * side. The money includes the run's tool requests (they belong to the
 * answer), except for a sum of titles alone.
 */
export async function sumRunCalls(
  runId: string,
  scope?: RunCallScope,
): Promise<RunTotals> {
  const where = runCallsIn(runId, scope);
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
      creditMicros: sql<string>`coalesce(sum(${modelCall.creditMicros}), 0)`,
      modelCalls: sql<string>`count(*)`,
      unpricedCalls: sql<string>`count(*) filter (where ${modelCall.costNanoUsd} is null)`,
      interruptedCalls: sql<string>`count(*) filter (where ${modelCall.status} = 'interrupted')`,
      // A summary's block arrives at its end: not the answer's first token.
      firstTokenAt: sql<
        string | null
      >`min(extract(epoch from ${modelCall.startedAt}) * 1000 + ${modelCall.timeToFirstTokenMs}) filter (where ${modelCall.purpose} <> 'compaction')`,
    })
    .from(modelCall)
    .where(where);
  const tools = await sumRunToolCharges(runId, scope);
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
    costNanoUsd: Number(totals?.costNanoUsd ?? 0) + tools.costNanoUsd,
    creditMicros: Number(totals?.creditMicros ?? 0) + tools.creditMicros,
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
      creditMicros: totals.creditMicros,
      modelCalls: totals.modelCalls,
      unpricedCalls: totals.unpricedCalls,
    })
    .where(eq(run.id, runId));
  return totals;
}
