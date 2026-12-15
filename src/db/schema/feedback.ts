import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import {
  MAX_FEEDBACK_COMMENT_CHARS,
  MESSAGE_FEEDBACK_RATINGS,
} from "../../lib/feedback/types";
import { primaryId, timestamps } from "../columns";
import { user } from "./auth";
import { chat, message } from "./chat";

/*
 * Feedback on answers (`src/lib/feedback/`, AGENTS.md "Feedback").
 *
 * A user's thumbs up or down on one of their own assistant messages, with
 * an optional note. One row per message; clearing the rating deletes it.
 * Feedback lives only here: the stored message and its metadata are never
 * touched (the history is append-only and replayed byte for byte).
 */

export const messageFeedback = pgTable(
  "message_feedback",
  {
    id: primaryId(),
    messageId: uuid()
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    chatId: uuid()
      .notNull()
      .references(() => chat.id, { onDelete: "cascade" }),
    /** The chat's owner (the only one who may rate its answers). */
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    rating: text({ enum: MESSAGE_FEEDBACK_RATINGS }).notNull(),
    /** The optional note; null when none (never an empty string). */
    comment: text(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("message_feedback_message_id_key").on(table.messageId),
    // Everything, newest first (an admin list).
    index("message_feedback_created_at_id_idx").on(
      table.createdAt.desc(),
      table.id,
    ),
    index("message_feedback_user_id_created_at_idx").on(
      table.userId,
      table.createdAt.desc(),
    ),
    index("message_feedback_rating_created_at_idx").on(
      table.rating,
      table.createdAt.desc(),
    ),
    // A chat's ratings, and the cascade when a chat is deleted.
    index("message_feedback_chat_id_idx").on(table.chatId),
    check(
      "message_feedback_rating_check",
      sql`${table.rating} in (${sql.raw(MESSAGE_FEEDBACK_RATINGS.map((value) => `'${value}'`).join(", "))})`,
    ),
    check(
      "message_feedback_comment_length_check",
      sql`${table.comment} is null or char_length(${table.comment}) between 1 and ${sql.raw(String(MAX_FEEDBACK_COMMENT_CHARS))}`,
    ),
  ],
);

export type MessageFeedback = typeof messageFeedback.$inferSelect;
