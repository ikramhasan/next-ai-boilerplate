"use server";

import { z } from "zod";
import { messageKey } from "@/i18n/keys";
import { reportRating } from "@/lib/analytics/ai";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import {
  type RatingResult,
  setMessageFeedbackComment,
  setMessageRating,
} from "./store";
import {
  MAX_FEEDBACK_COMMENT_CHARS,
  MESSAGE_FEEDBACK_RATINGS,
  type MessageFeedbackValue,
} from "./types";

/*
 * Server actions for rating answers. The user is the session's; a message
 * that is missing, someone else's, not an answer or not finished with
 * content is a 404 "not found" alike, and so is a note without a rating.
 */

const RATE = { name: "feedback", window: 60, max: 120 } as const;

function found<T>(value: T | null): T {
  if (value === null) {
    throw new ActionError(404, "chat.feedback.errors.cannotRate");
  }
  return value;
}

/** Rate an answer (`up` / `down`) or clear its rating (`null`). */
export async function rateMessageAction(
  input: unknown,
): Promise<ActionResult<RatingResult>> {
  return runAction(
    z.object({
      messageId: z.uuid(),
      rating: z.enum(MESSAGE_FEEDBACK_RATINGS).nullable(),
    }),
    input,
    async (data, user) => {
      const result = found(
        await setMessageRating(user.id, data.messageId, data.rating),
      );
      if (result.state === "saved") {
        // The rating, never the note.
        reportRating(user.id, data.messageId, data.rating ?? "cleared");
      }
      return result;
    },
    { rateLimit: RATE },
  );
}

/** Set the note of an answer's rating (empty: no note). */
export async function setFeedbackCommentAction(
  input: unknown,
): Promise<ActionResult<MessageFeedbackValue>> {
  return runAction(
    z.object({
      messageId: z.uuid(),
      comment: z
        .string()
        .max(
          MAX_FEEDBACK_COMMENT_CHARS,
          messageKey("chat.feedback.errors.noteTooLong"),
        ),
    }),
    input,
    async (data, user) =>
      found(
        await setMessageFeedbackComment(user.id, data.messageId, data.comment),
      ),
    { rateLimit: RATE },
  );
}
