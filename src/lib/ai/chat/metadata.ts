import type {
  ChatErrorInfo,
  ChatMessageStatus,
  ChatMessageUsage,
} from "./types";

/*
 * Usage arithmetic for message metadata. Pure; runs in the stream pipeline
 * (in routes and steps) and in tests.
 */

/** One model call, as streamed after the call ends. */
export interface CallUsage {
  servedModel?: string;
  inputNoCacheTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  /** Null when the call's price was unknown. */
  costNanoUsd: number | null;
  timeToFirstTokenMs?: number;
  finishReason?: string;
}

/** Totals over calls (and runs). */
export interface UsageSums {
  inputNoCacheTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  /** Null as soon as one call had no price. */
  costNanoUsd: number | null;
  modelCalls: number;
  toolCalls: number;
  durationMs?: number;
  timeToFirstTokenMs?: number;
}

/** What a run writes to its stream when it ends. */
export interface RunEnd {
  status: Exclude<ChatMessageStatus, "streaming">;
  finishReason?: string;
  error?: ChatErrorInfo;
  servedModel?: string;
  /** The run's billed totals (every completed call). */
  usage: UsageSums;
}

export function emptyUsage(): UsageSums {
  return {
    inputNoCacheTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costNanoUsd: 0,
    modelCalls: 0,
    toolCalls: 0,
  };
}

function addCost(a: number | null, b: number | null): number | null {
  return a === null || b === null ? null : a + b;
}

function addOptional(a?: number, b?: number): number | undefined {
  if (a === undefined) {
    return b;
  }
  return b === undefined ? a : a + b;
}

function isCall(value: CallUsage | UsageSums): value is CallUsage {
  return !("modelCalls" in value);
}

/** `sums` plus one call or plus other sums. `null` adds nothing. */
export function addUsage(
  sums: UsageSums,
  more: CallUsage | UsageSums | null,
): UsageSums {
  if (!more) {
    return sums;
  }
  const next: UsageSums = {
    inputNoCacheTokens: sums.inputNoCacheTokens + more.inputNoCacheTokens,
    cacheReadTokens: sums.cacheReadTokens + more.cacheReadTokens,
    cacheWriteTokens: sums.cacheWriteTokens + more.cacheWriteTokens,
    outputTokens: sums.outputTokens + more.outputTokens,
    reasoningTokens: sums.reasoningTokens + more.reasoningTokens,
    costNanoUsd: addCost(sums.costNanoUsd, more.costNanoUsd),
    modelCalls: sums.modelCalls + (isCall(more) ? 1 : more.modelCalls),
    toolCalls: sums.toolCalls + (isCall(more) ? 0 : more.toolCalls),
  };
  const duration = isCall(more)
    ? sums.durationMs
    : addOptional(sums.durationMs, more.durationMs);
  if (duration !== undefined) {
    next.durationMs = duration;
  }
  // Time to first token is the first turn's: the earliest one wins.
  const ttft = sums.timeToFirstTokenMs ?? more.timeToFirstTokenMs;
  if (ttft !== undefined) {
    next.timeToFirstTokenMs = ttft;
  }
  return next;
}

const NANO_USD_PER_USD = 1_000_000_000;

/** Sums -> `metadata.usage`, the shape `MessageUsage` renders. */
export function toMessageUsage(
  sums: UsageSums,
  models: { servedModel?: string; requestedModel?: string },
): ChatMessageUsage {
  const usage: ChatMessageUsage = {
    inputTokens: sums.inputNoCacheTokens,
    cacheReadTokens: sums.cacheReadTokens,
    cacheWriteTokens: sums.cacheWriteTokens,
    outputTokens: sums.outputTokens,
    reasoningTokens: sums.reasoningTokens,
    totalTokens:
      sums.inputNoCacheTokens +
      sums.cacheReadTokens +
      sums.cacheWriteTokens +
      sums.outputTokens,
    cost:
      sums.costNanoUsd === null ? null : sums.costNanoUsd / NANO_USD_PER_USD,
    costNanoUsd: sums.costNanoUsd,
    currency: "USD",
    modelCalls: sums.modelCalls,
    toolCalls: sums.toolCalls,
  };
  const model = models.servedModel ?? models.requestedModel;
  if (model) {
    usage.model = model;
  }
  if (models.requestedModel && model !== models.requestedModel) {
    usage.requestedModel = models.requestedModel;
  }
  if (sums.durationMs !== undefined) {
    usage.durationMs = sums.durationMs;
  }
  if (sums.timeToFirstTokenMs !== undefined) {
    usage.timeToFirstTokenMs = sums.timeToFirstTokenMs;
  }
  return usage;
}

/** A stored message's usage, as the base an approval continuation adds to. */
export function usageBaseOf(
  usage: ChatMessageUsage | undefined,
): UsageSums | null {
  if (!usage) {
    return null;
  }
  const base: UsageSums = {
    inputNoCacheTokens: usage.inputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningTokens,
    costNanoUsd: usage.costNanoUsd,
    modelCalls: usage.modelCalls,
    toolCalls: usage.toolCalls,
  };
  if (usage.durationMs !== undefined) {
    base.durationMs = usage.durationMs;
  }
  if (usage.timeToFirstTokenMs !== undefined) {
    base.timeToFirstTokenMs = usage.timeToFirstTokenMs;
  }
  return base;
}
