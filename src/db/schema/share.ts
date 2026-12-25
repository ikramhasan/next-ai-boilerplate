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
import {
  MAX_REPORT_NOTE_CHARS,
  SHARE_REPORT_REASONS,
} from "../../lib/sharing/limits";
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
 * - An admin's takedown keeps the row and sets `taken_down_at`: the link is
 *   dead for everyone and, while the row is there, the chat cannot be
 *   shared again.
 *
 *   chat ── share_report (what viewers of a public link reported)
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
    /**
     * An admin took the link down (`src/lib/admin/share-reports.ts`): it
     * opens for nobody, and the owner can neither stop nor share again.
     */
    takenDownAt: timestamptz(),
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

const SHARE_REPORT_RESOLUTIONS = ["removed", "dismissed"] as const;

/**
 * A viewer's report of a public link (`src/lib/sharing/reports.ts`). It
 * says what was reported and why, and nothing about who reported it: no
 * account, address or browser is stored, so there is nothing to leak to the
 * owner. It belongs to the chat, not the share, so it stays readable when
 * the owner stops sharing. All of a chat's open reports are settled together.
 */
export const shareReport = pgTable(
  "share_report",
  {
    id: primaryId(),
    chatId: uuid().notNull(),
    /**
     * The last message the viewer saw (the snapshot then). No foreign key:
     * messages only go with their chat.
     */
    leafMessageId: uuid().notNull(),
    reason: text({ enum: SHARE_REPORT_REASONS }).notNull(),
    /** The reporter's own words, for admins only. */
    note: text(),
    createdAt: timestamptz().notNull().defaultNow(),
    /** Null while open. */
    resolvedAt: timestamptz(),
    resolution: text({ enum: SHARE_REPORT_RESOLUTIONS }),
  },
  (table) => [
    index("share_report_chat_id_idx").on(table.chatId),
    index("share_report_open_idx")
      .on(table.chatId, table.createdAt)
      .where(sql`${table.resolvedAt} is null`),
    foreignKey({
      name: "share_report_chat_id_fkey",
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }).onDelete("cascade"),
    check(
      "share_report_reason_check",
      sql`${table.reason} in (${sql.raw(SHARE_REPORT_REASONS.map((reason) => `'${reason}'`).join(", "))})`,
    ),
    check(
      "share_report_note_check",
      sql`length(${table.note}) between 1 and ${sql.raw(String(MAX_REPORT_NOTE_CHARS))}`,
    ),
    check(
      "share_report_resolved_check",
      sql`(${table.resolvedAt} is null) = (${table.resolution} is null) and (${table.resolution} is null or ${table.resolution} in ('removed', 'dismissed'))`,
    ),
  ],
);

export type ChatShare = typeof chatShare.$inferSelect;
