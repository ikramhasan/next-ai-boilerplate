import type { UsageTotals } from "@/lib/ai/chat/data";

/*
 * The four token types every chart, legend and table on the usage page
 * splits by, in the fixed chart-color order (never re-ordered by size, so
 * a type keeps its color everywhere). They add up to the total: input is
 * uncached + cache reads + cache writes; reasoning is part of output.
 */
export const TOKEN_SERIES = [
  {
    key: "inputNoCacheTokens",
    label: "Uncached input",
    color: "var(--chart-1)",
  },
  { key: "cacheReadTokens", label: "Cache reads", color: "var(--chart-2)" },
  { key: "cacheWriteTokens", label: "Cache writes", color: "var(--chart-3)" },
  { key: "outputTokens", label: "Output", color: "var(--chart-4)" },
] as const satisfies readonly {
  key: keyof UsageTotals;
  label: string;
  color: string;
}[];

export const COST_COLOR = "var(--chart-1)";

/** Share of input tokens read from the prompt cache (0 to 1). */
export function cacheShare(totals: UsageTotals): number {
  return totals.inputTokens > 0
    ? totals.cacheReadTokens / totals.inputTokens
    : 0;
}
