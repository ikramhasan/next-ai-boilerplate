import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRIES,
  MAX_MEMORY_ENTRY_CHARS,
  MAX_MEMORY_TOKENS,
  memoryContentLength,
  normalizeMemoryContent,
} from "./limits";

/*
 * How full a user's memory is, and whether a draft fits, measured exactly
 * as the store measures it (`store.ts`, with the same `limits.ts`). Pure
 * and client-safe: the settings page checks a draft before sending it; the
 * store still decides.
 */

export interface MemoryUsageCounts {
  entries: number;
  /** Estimated tokens of all entries (`estimateMemoryTokens`, summed). */
  tokens: number;
}

/** The usage of these entries, as the store sums it. */
export function memoryUsageOf(
  entries: readonly { content: string }[],
): MemoryUsageCounts {
  return {
    entries: entries.length,
    tokens: entries.reduce(
      (sum, entry) => sum + estimateMemoryTokens(entry.content),
      0,
    ),
  };
}

/** From 0 to 1: the fuller of the two caps (entries, tokens). */
export function memoryFill(usage: MemoryUsageCounts): number {
  return Math.min(
    1,
    Math.max(
      usage.entries / MAX_MEMORY_ENTRIES,
      usage.tokens / MAX_MEMORY_TOKENS,
    ),
  );
}

/** Which cap is reached, if any: nothing more can be added. */
export function memoryFullReason(
  usage: MemoryUsageCounts,
): "full-entries" | "full-tokens" | null {
  if (usage.entries >= MAX_MEMORY_ENTRIES) {
    return "full-entries";
  }
  return usage.tokens >= MAX_MEMORY_TOKENS ? "full-tokens" : null;
}

/** Fill from which the page says memory is almost full. */
export const MEMORY_ALMOST_FULL = 0.9;

export type MemoryDraftProblem =
  | "empty"
  | "too-long"
  | "full-entries"
  | "full-tokens";

/**
 * Why `draft` cannot be saved as a new entry (`replacing`: undefined) or in
 * place of an entry with `replacing` tokens, or null when it fits. Mirrors
 * the store's checks in their order. (An exact duplicate of an existing
 * entry is fine with the store even when full; the page does not know, and
 * refuses it early only in that corner.)
 */
export function memoryDraftProblem(
  draft: string,
  usage: MemoryUsageCounts,
  replacing?: { tokens: number },
): MemoryDraftProblem | null {
  const content = normalizeMemoryContent(draft);
  if (content.length === 0) {
    return "empty";
  }
  if (memoryContentLength(content) > MAX_MEMORY_ENTRY_CHARS) {
    return "too-long";
  }
  if (!replacing && usage.entries >= MAX_MEMORY_ENTRIES) {
    return "full-entries";
  }
  const tokens = estimateMemoryTokens(content);
  const others = usage.tokens - (replacing?.tokens ?? 0);
  return others + tokens > MAX_MEMORY_TOKENS ? "full-tokens" : null;
}

/** The draft's length as stored (normalized), in code points. */
export function memoryDraftLength(draft: string): number {
  return memoryContentLength(normalizeMemoryContent(draft));
}
