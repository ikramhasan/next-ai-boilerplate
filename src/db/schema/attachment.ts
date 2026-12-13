import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps } from "../columns";
import { user } from "./auth";

/**
 * A file a user uploaded for the chat (`src/lib/attachments/`).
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
 * - `byteSize` is the size of the stored file (after re-encoding images);
 *   the quota sums it. Thumbnails are small and not counted.
 */
export const attachment = pgTable(
  "attachment",
  {
    id: primaryId(),
    userId: uuid().notNull(),
    storageKey: text().notNull(),
    thumbnailKey: text(),
    filename: text().notNull(),
    mediaType: text().notNull(),
    byteSize: bigint({ mode: "number" }).notNull(),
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
      "attachment_message_has_chat_check",
      sql`${table.messageId} is null or ${table.chatId} is not null`,
    ),
  ],
);

export type Attachment = typeof attachment.$inferSelect;
