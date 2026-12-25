import { z } from "zod";

/*
 * Why someone cancelled their plan: the options and the text of the cancel
 * dialog. Client-safe. Giving an answer is optional and must never stand in
 * the way of cancelling, so reading one never fails: whatever is not an
 * answer is no answer.
 */

/** Stored, and sent to analytics: never rename or repurpose one. */
export const CANCEL_REASONS = [
  "price",
  "unused",
  "quality",
  "features",
  "reliability",
  "usability",
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** The longest text, in characters (also a check on the column). */
export const MAX_CANCEL_COMMENT_CHARS = 1000;

export interface CancelAnswer {
  reasons: CancelReason[];
  /** What they wrote; null when nothing. */
  comment: string | null;
}

const NO_ANSWER: CancelAnswer = { reasons: [], comment: null };

function commentOf(text: string): string | null {
  // Postgres takes no NUL in text.
  const kept = text
    .replaceAll("\0", "")
    .trim()
    .slice(0, MAX_CANCEL_COMMENT_CHARS)
    .trim();
  return kept || null;
}

/** An answer from the browser. Accepts anything; keeps what it knows. */
export const cancelAnswerSchema = z
  .object({
    reasons: z
      .array(z.unknown())
      .catch([])
      .transform((given) =>
        CANCEL_REASONS.filter((reason) => given.includes(reason)),
      ),
    comment: z.string().catch("").transform(commentOf),
  })
  .catch(NO_ANSWER);
