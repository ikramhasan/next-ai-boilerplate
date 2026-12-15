/*
 * Feedback on answers, as the client and the server share it. Client-safe:
 * no server imports. The table is `message_feedback`
 * (`src/db/schema/feedback.ts`).
 */

export const MESSAGE_FEEDBACK_RATINGS = ["up", "down"] as const;

export type MessageFeedbackRating = (typeof MESSAGE_FEEDBACK_RATINGS)[number];

/** A message's rating and its optional note (null: no note). */
export interface MessageFeedbackValue {
  rating: MessageFeedbackRating;
  comment: string | null;
}

/** Ratings of one chat's messages, by message id. */
export type ChatFeedback = Record<string, MessageFeedbackValue>;

/** The longest note, in characters (also a check on the column). */
export const MAX_FEEDBACK_COMMENT_CHARS = 2000;

/** Answers that finished with content can be rated. */
const RATABLE_MESSAGE_STATUSES = ["completed", "stopped"] as const;

export function isRatableStatus(status: string | undefined): boolean {
  return (RATABLE_MESSAGE_STATUSES as readonly (string | undefined)[]).includes(
    status,
  );
}

/** A note as stored: trimmed, and null when nothing is left. */
export function normalizeComment(
  comment: string | null | undefined,
): string | null {
  const trimmed = comment?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * What a rating click leaves in force: the same rating again keeps its
 * note, the other one starts without a note, `null` clears it all. The
 * client shows this at once; the server stores the same.
 */
export function nextFeedbackValue(
  previous: MessageFeedbackValue | null,
  rating: MessageFeedbackRating | null,
): MessageFeedbackValue | null {
  if (rating === null) {
    return null;
  }
  return {
    rating,
    comment: previous?.rating === rating ? previous.comment : null,
  };
}
