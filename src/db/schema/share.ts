import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps, timestamptz } from "../columns";
import { user } from "./auth";
import { chat, message } from "./chat";

/*
 * Sharing a chat (`src/lib/sharing/`).
 *
 *   chat ── chat_share (at most one per chat; `/share/<id>`)
 *             └─ chat_share_recipient (one per invited email address)
 *
 * - `chat_share.id` is a random UUID v4 (`gen_random_uuid()`), not the
 *   time-ordered `uuidv7()` of `primaryId()`: for a public share the id is
 *   the only secret, so it must not be guessable from when it was made.
 * - A share is a snapshot: viewers see the ancestor path of
 *   `leaf_message_id` (the owner's selected leaf when shared or last
 *   updated). Nothing is copied; messages are never rewritten.
 * - Invited people are matched by email address (a signed-in, verified
 *   account whose lower-cased email equals a recipient row), never by a
 *   token: forwarding an invitation gives nobody access.
 * - Stopping sharing deletes the row (recipients cascade); sharing again
 *   makes a new id, so an old link stays dead. Deleting the chat, its
 *   messages or the account deletes the share too.
 */

export const chatShare = pgTable(
  "chat_share",
  {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    chatId: uuid().notNull(),
    /** The chat's owner (who shared it). */
    userId: uuid().notNull(),
    /** The last message viewers see; they see its ancestor path. */
    leafMessageId: uuid().notNull(),
    /** Anyone with the link (no account needed); else invited people only. */
    isPublic: boolean().notNull().default(false),
    /** When `leaf_message_id` was last set. */
    snapshotAt: timestamptz().notNull().defaultNow(),
    ...timestamps(),
  },
  (table) => [
    // One share per chat; also the index the chat's delete cascade uses.
    uniqueIndex("chat_share_chat_id_key").on(table.chatId),
    // Deleting a user or a message looks up the shares that point at it,
    // and must not scan the table to do so.
    index("chat_share_user_id_idx").on(table.userId),
    index("chat_share_leaf_message_id_idx").on(table.leafMessageId),
    foreignKey({
      name: "chat_share_chat_id_fkey",
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "chat_share_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [user.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "chat_share_leaf_message_id_fkey",
      columns: [table.leafMessageId],
      foreignColumns: [message.id],
    }).onDelete("cascade"),
  ],
);

export const chatShareRecipient = pgTable(
  "chat_share_recipient",
  {
    id: primaryId(),
    shareId: uuid().notNull(),
    /** Trimmed and lower-cased (no `+tag` folding). */
    email: text().notNull(),
    /** When the SMTP server accepted the invitation; null until then. */
    emailedAt: timestamptz(),
    /**
     * The first time the recipient opened the share. Drives their own
     * "new" badge only; never shown to the owner (no read receipts).
     */
    viewedAt: timestamptz(),
    createdAt: timestamptz().notNull().defaultNow(),
  },
  (table) => [
    // A unique index, not `unique()`: see "Composite unique keys" in AGENTS.md.
    uniqueIndex("chat_share_recipient_share_id_email_key").on(
      table.shareId,
      table.email,
    ),
    // "Shared with me": the viewer's address across every share.
    index("chat_share_recipient_email_idx").on(table.email),
    foreignKey({
      name: "chat_share_recipient_share_id_fkey",
      columns: [table.shareId],
      foreignColumns: [chatShare.id],
    }).onDelete("cascade"),
    check(
      "chat_share_recipient_email_lower_check",
      sql`${table.email} = lower(${table.email})`,
    ),
  ],
);

export type ChatShare = typeof chatShare.$inferSelect;
