/*
 * The user's own Usage page (`usage.ts`): client-safe types, constants and the
 * pure shaping of the list.
 * Amounts are integer micro-credits; nothing here is money or tokens.
 */

/** Days the page covers, today included. */
export const USAGE_DAYS = 30;

/** Chats listed by name; the rest are one "N more chats" row. */
export const USAGE_TOP_CHATS = 10;

export interface CreditUsageDay {
  /** The calendar day in the user's time zone, `YYYY-MM-DD`. */
  day: string;
  creditMicros: number;
}

/** What credits paid for. */
export type CreditUsageSource =
  | {
      kind: "chat";
      chatId: string;
      /** Null while the chat has no title yet. */
      title: string | null;
      creditMicros: number;
    }
  /** Voice dictation sessions. */
  | { kind: "dictation"; creditMicros: number }
  /** Attached audio and video, transcribed. */
  | { kind: "transcription"; creditMicros: number }
  /** Chats deleted since. */
  | { kind: "deleted"; creditMicros: number }
  /** The chats after the first `USAGE_TOP_CHATS`. */
  | { kind: "more"; count: number; creditMicros: number };

export interface CreditUsage {
  /** Every day of the window, oldest first, zero-filled. */
  days: CreditUsageDay[];
  totalMicros: number;
  /** Chats by credits used, largest first; see `topSources`. */
  sources: CreditUsageSource[];
}

/**
 * The `USAGE_TOP_CHATS` chats that used the most, with dictation,
 * transcriptions and deleted chats where there are any, largest first, then the remaining
 * chats as one row. Input is sorted by credits, largest first.
 */
export function topSources(
  sorted: readonly CreditUsageSource[],
): CreditUsageSource[] {
  const chats = sorted.filter((source) => source.kind === "chat");
  const others = sorted.filter((source) => source.kind !== "chat");
  const top = chats.slice(0, USAGE_TOP_CHATS);
  const rest = chats.slice(USAGE_TOP_CHATS);
  const result = [...top, ...others].sort(
    (a, b) => b.creditMicros - a.creditMicros,
  );
  if (rest.length > 0) {
    result.push({
      kind: "more",
      count: rest.length,
      creditMicros: rest.reduce((sum, source) => sum + source.creditMicros, 0),
    });
  }
  return result;
}
