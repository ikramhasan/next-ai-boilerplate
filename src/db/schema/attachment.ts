import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps } from "../columns";
import { user } from "./auth";
import { chat, message } from "./chat";

/**
 * A file a user uploaded for the chat, or one the model made for its answer
 * (`saveFile`, linked to that answer from the start): `src/lib/attachments/`.
 *
 * - `storageKey`/`thumbnailKey` are built on the server
 *   (`newAttachmentKey`); the user's filename lives only in `filename`,
 *   sanitised, and never reaches a key or a path.
 * - `status` is `pending` from the moment the quota is reserved until both
 *   objects are stored, then `ready`. Only `ready` rows are served or sent to
 *   the model. Pending rows count against the quota, which is what stops
 *   parallel uploads from overshooting it.
 * - `chatId`/`messageId` stay null until the message that carries the file
 *   is saved. They are plain UUID columns without foreign keys: the chat
 *   tables did not exist when this table was added, and deleting a chat must
 *   also delete the stored objects, which a cascade cannot do (the chat code
 *   calls `deleteChatAttachments`).
 * - `storageKey`, `mediaType`, `byteSize` and `contentHash` describe the
 *   object the model reads: a WebP image, a PDF (uploaded, or converted
 *   from Word or PowerPoint), or UTF-8 text (a spreadsheet read into CSV, or
 *   a text file decoded and cut to size). The model is sent exactly these
 *   bytes on every turn; `contentHash` proves it.
 * - `originalKey`/`originalByteSize` are the upload itself, kept when the
 *   model reads something else (documents converted or read into text), so
 *   the download gives back what the user attached. Both null otherwise:
 *   images (re-encoding strips their metadata on purpose), PDFs and text
 *   stored as uploaded, and every row from before the column existed.
 * - A recording (audio, video) is `pending` from the moment its upload is
 *   opened until its transcript is stored (`src/lib/transcription/`):
 *   `originalKey` is the recording, `storageKey` the transcript's place, and
 *   until it is written `byteSize` is 1 and `contentHash` empty. `uploadId`
 *   is the storage's id of the multipart upload while parts still arrive.
 * - The quota sums `byteSize` and `originalByteSize`. Thumbnails are small
 *   and not counted.
 * - `pageCount` is the pages of the PDF the model reads (null for images,
 *   text, and older rows).
 */
export const attachment = pgTable(
  "attachment",
  {
    id: primaryId(),
    userId: uuid().notNull(),
    storageKey: text().notNull(),
    thumbnailKey: text(),
    originalKey: text(),
    filename: text().notNull(),
    mediaType: text().notNull(),
    byteSize: bigint({ mode: "number" }).notNull(),
    originalByteSize: bigint({ mode: "number" }),
    /** The open multipart upload of `originalKey`; null once it is whole. */
    uploadId: text(),
    pageCount: integer(),
    width: integer(),
    height: integer(),
    /** SHA-256 of the stored bytes, hex. Also the HTTP ETag. */
    contentHash: text().notNull(),
    status: text({ enum: ["pending", "ready"] })
      .notNull()
      .default("pending"),
    chatId: uuid(),
    messageId: uuid(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "attachment_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [user.id],
    }).onDelete("cascade"),
    unique("attachment_storage_key_key").on(table.storageKey),
    unique("attachment_original_key_key").on(table.originalKey),
    index("attachment_user_id_created_at_idx").on(
      table.userId,
      table.createdAt,
    ),
    index("attachment_message_id_idx").on(table.messageId),
    index("attachment_chat_id_idx").on(table.chatId),
    // The cleanup job's scan: unattached rows by age.
    index("attachment_unattached_created_at_idx")
      .on(table.createdAt)
      .where(sql`${table.messageId} is null`),
    check(
      "attachment_status_check",
      sql`${table.status} in ('pending', 'ready')`,
    ),
    check("attachment_byte_size_check", sql`${table.byteSize} > 0`),
    check(
      "attachment_original_check",
      sql`(${table.originalKey} is null) = (${table.originalByteSize} is null)`,
    ),
    check(
      "attachment_original_byte_size_check",
      sql`${table.originalByteSize} is null or ${table.originalByteSize} > 0`,
    ),
    check(
      "attachment_page_count_check",
      sql`${table.pageCount} is null or ${table.pageCount} > 0`,
    ),
    check(
      "attachment_message_has_chat_check",
      sql`${table.messageId} is null or ${table.chatId} is not null`,
    ),
  ],
);

/**
 * An attachment a branched chat uses (`src/lib/ai/chat/branch-chat.ts`)
 * while it belongs to another chat (`attachment.chat_id`). A branch keeps
 * its messages' attachment ids (the text Claude signed names them), so the
 * file is shared, not copied, and counts once against the quota. When the
 * chat it belongs to is deleted it moves to a branch that still uses it
 * (`deleteChatAttachments`).
 */
export const branchAttachment = pgTable(
  "branch_attachment",
  {
    attachmentId: uuid().notNull(),
    chatId: uuid().notNull(),
    /** The branch's copy of the message that carries (or made) the file. */
    messageId: uuid().notNull(),
  },
  (table) => [
    primaryKey({
      name: "branch_attachment_pkey",
      columns: [table.attachmentId, table.chatId],
    }),
    // For the cascades from a deleted chat and its messages.
    index("branch_attachment_chat_id_idx").on(table.chatId),
    index("branch_attachment_message_id_idx").on(table.messageId),
    foreignKey({
      name: "branch_attachment_attachment_id_fkey",
      columns: [table.attachmentId],
      foreignColumns: [attachment.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_attachment_chat_id_fkey",
      columns: [table.chatId],
      foreignColumns: [chat.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "branch_attachment_message_id_fkey",
      columns: [table.messageId],
      foreignColumns: [message.id],
    }).onDelete("cascade"),
  ],
);

export type Attachment = typeof attachment.$inferSelect;
