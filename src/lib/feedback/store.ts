import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat, message } from "@/db/schema/chat";
import { messageFeedback } from "@/db/schema/feedback";
import {
  type ChatFeedback,
  isRatableStatus,
  type MessageFeedbackRating,
  type MessageFeedbackValue,
  normalizeComment,
} from "./types";

/*
 * Ratings of answers (`message_feedback`). Every function takes the
 * signed-in user's id (from the session, never from the client) and only
 * reads or changes ratings of that user's own chats: a message that is
 * missing, in someone else's chat, not an assistant message or not
 * finished with content is `null` ("not found") alike.
 *
 * The stored message is never touched: feedback lives in its own table.
 */

export type RatingResult =
  /** The rating now in force (null: cleared). */
  | { state: "saved"; value: MessageFeedbackValue | null }
  /**
   * The answer has finished on the client but its row is not saved as
   * finished yet (`finalizeTurn` closes the stream before it saves, and a
   * crash in between delays the save until the run is replayed): nothing
   * was written; ask again shortly.
   */
  | { state: "pending" };

/**
 * Set (`up` / `down`) or clear (`null`) the rating of one of the user's
 * answers. Setting the same rating again keeps the note; switching to the
 * other one clears it; clearing deletes the row, note included.
 */
export async function setMessageRating(
  userId: string,
  messageId: string,
  rating: MessageFeedbackRating | null,
): Promise<RatingResult | null> {
  return db.transaction(async (tx) => {
    // Locks the message row so it cannot be deleted under the insert.
    const [target] = await tx
      .select({ chatId: message.chatId, status: message.status })
      .from(message)
      .innerJoin(chat, eq(chat.id, message.chatId))
      .where(
        and(
          eq(message.id, messageId),
          eq(message.role, "assistant"),
          eq(chat.userId, userId),
        ),
      )
      .for("share", { of: message });
    if (!target) {
      return null;
    }
    if (target.status === "streaming") {
      return { state: "pending" } as const;
    }
    if (!isRatableStatus(target.status)) {
      return null;
    }
    if (rating === null) {
      await tx
        .delete(messageFeedback)
        .where(
          and(
            eq(messageFeedback.messageId, messageId),
            eq(messageFeedback.userId, userId),
          ),
        );
      return { state: "saved", value: null } as const;
    }
    const [row] = await tx
      .insert(messageFeedback)
      .values({ messageId, chatId: target.chatId, userId, rating })
      .onConflictDoUpdate({
        target: messageFeedback.messageId,
        set: {
          rating,
          // The note was about the old rating: a switch drops it.
          comment: sql`case when ${messageFeedback.rating} = excluded.rating then ${messageFeedback.comment} else null end`,
          updatedAt: new Date(),
        },
        setWhere: eq(messageFeedback.userId, userId),
      })
      .returning({
        rating: messageFeedback.rating,
        comment: messageFeedback.comment,
      });
    return row ? ({ state: "saved", value: row } as const) : null;
  });
}

/**
 * Set the note of the user's existing rating of a message (trimmed; empty
 * is no note). No rating: `null` (not found).
 */
export async function setMessageFeedbackComment(
  userId: string,
  messageId: string,
  comment: string | null,
): Promise<MessageFeedbackValue | null> {
  const [row] = await db
    .update(messageFeedback)
    .set({ comment: normalizeComment(comment), updatedAt: new Date() })
    .where(
      and(
        eq(messageFeedback.messageId, messageId),
        eq(messageFeedback.userId, userId),
      ),
    )
    .returning({
      rating: messageFeedback.rating,
      comment: messageFeedback.comment,
    });
  return row ?? null;
}

/** The user's ratings in one of their chats, by message id. */
export async function getChatFeedback(
  userId: string,
  chatId: string,
): Promise<ChatFeedback> {
  const rows = await db
    .select({
      messageId: messageFeedback.messageId,
      rating: messageFeedback.rating,
      comment: messageFeedback.comment,
    })
    .from(messageFeedback)
    .where(
      and(
        eq(messageFeedback.chatId, chatId),
        eq(messageFeedback.userId, userId),
      ),
    );
  return Object.fromEntries(
    rows.map((row) => [
      row.messageId,
      { rating: row.rating, comment: row.comment },
    ]),
  );
}
