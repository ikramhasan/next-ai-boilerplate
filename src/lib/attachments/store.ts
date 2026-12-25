import { log } from "@/lib/log";
import "server-only";
import { createHash } from "node:crypto";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { attachment, branchAttachment } from "@/db/schema/attachment";
import { chat } from "@/db/schema/chat";
import { ATTACHMENT_QUOTA_BYTES } from "@/lib/attachments/limits";
import type { ProcessedAttachment } from "@/lib/attachments/process";
import { isAttachmentId } from "@/lib/attachments/url";
import {
  attachmentsPrefix,
  newAttachmentKey,
  storedStorageKey,
} from "@/lib/storage/keys";
import {
  abortMultipartUpload,
  deleteObject,
  deletePrefix,
  putObject,
} from "@/lib/storage/s3";

/*
 * Attachment rows and objects. Every function is scoped to the user id the
 * caller took from the session; ids from the client are checked for shape
 * before they reach a query.
 */

export class QuotaExceededError extends Error {
  constructor() {
    super("Attachment storage quota exceeded.");
    this.name = "QuotaExceededError";
  }
}

// What a row counts against the quota: the object the model reads and the
// kept upload, if any.
const bytesUsed = sql<string>`coalesce(sum(${attachment.byteSize} + coalesce(${attachment.originalByteSize}, 0)), 0)`;

/** Bytes the user has stored or is uploading right now. */
export async function attachmentBytesUsed(userId: string): Promise<number> {
  const [row] = await db
    .select({ used: bytesUsed })
    .from(attachment)
    .where(eq(attachment.userId, userId));
  return Number(row?.used ?? 0);
}

/** The object keys of a row, for `deleteStoredObjects`. */
export const storedKeyColumns = {
  storageKey: attachment.storageKey,
  thumbnailKey: attachment.thumbnailKey,
  originalKey: attachment.originalKey,
  uploadId: attachment.uploadId,
};

type StoredKeys = {
  storageKey: string;
  thumbnailKey: string | null;
  originalKey: string | null;
  uploadId?: string | null;
};

/**
 * Delete the objects behind removed rows, and the parts of a recording that
 * was still going up; failures are logged, not thrown.
 */
export async function deleteStoredObjects(rows: readonly StoredKeys[]) {
  await Promise.all(
    rows.map(({ originalKey, uploadId }) =>
      originalKey && uploadId
        ? abortMultipartUpload(originalKey, uploadId).catch(
            (error: unknown) => {
              log.error("[attachments] failed to abort an upload", error);
            },
          )
        : undefined,
    ),
  );
  const keys = rows.flatMap((row) =>
    [row.storageKey, row.thumbnailKey, row.originalKey].filter(
      (key): key is string => key !== null,
    ),
  );
  await Promise.all(
    keys.map((key) =>
      deleteObject(storedStorageKey(key)).catch((error: unknown) => {
        log.error("[attachments] failed to delete object", error);
      }),
    ),
  );
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Whether `bytes` more fit the user's quota. Holds the user's quota lock
 * until the transaction ends: insert the row that uses them in it.
 */
export async function fitsQuota(
  tx: Transaction,
  userId: string,
  bytes: number,
): Promise<boolean> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`attachment-quota:${userId}`}, 0))`,
  );
  const [usage] = await tx
    .select({ used: bytesUsed })
    .from(attachment)
    .where(eq(attachment.userId, userId));
  return Number(usage?.used ?? 0) + bytes <= ATTACHMENT_QUOTA_BYTES;
}

/**
 * Reserve quota, store the objects and mark the attachment ready. The quota
 * check and the insert run under a per-user advisory lock, and pending rows
 * count against the quota, so parallel uploads cannot overshoot it. Throws
 * `QuotaExceededError`.
 */
export async function createAttachment({
  userId,
  file,
  filename,
  link,
}: {
  userId: string;
  file: ProcessedAttachment;
  filename: string;
  /**
   * The answer a file was made for (`saveFile`): linked from the start, so
   * it goes with its chat and the cleanup of unattached uploads leaves it.
   */
  link?: { chatId: string; messageId: string };
}) {
  const storageKey = newAttachmentKey(userId);
  const thumbnailKey = file.thumbnail ? newAttachmentKey(userId) : null;
  // Under the same prefix, so deleting the account removes it too.
  const originalKey = file.original ? newAttachmentKey(userId) : null;
  const byteSize = file.data.byteLength;
  const originalByteSize = file.original?.byteLength ?? null;
  const contentHash = createHash("sha256").update(file.data).digest("hex");

  const reserved = await db.transaction(async (tx) => {
    if (!(await fitsQuota(tx, userId, byteSize + (originalByteSize ?? 0)))) {
      return null;
    }
    if (link) {
      // Not while the chat is being deleted: its files would stay behind.
      const [owned] = await tx
        .select({ id: chat.id })
        .from(chat)
        .where(and(eq(chat.id, link.chatId), eq(chat.userId, userId)))
        .for("share");
      if (!owned) {
        throw new Error("The chat no longer exists.");
      }
    }
    const [row] = await tx
      .insert(attachment)
      .values({
        userId,
        storageKey,
        thumbnailKey,
        originalKey,
        filename,
        mediaType: file.mediaType,
        byteSize,
        originalByteSize,
        pageCount: file.pageCount,
        width: file.width,
        height: file.height,
        contentHash,
        status: "pending",
        ...link,
      })
      .returning({ id: attachment.id });
    return row ?? null;
  });
  if (!reserved) {
    throw new QuotaExceededError();
  }

  try {
    await putObject({
      key: storageKey,
      body: file.data,
      contentType: file.mediaType,
      contentLength: byteSize,
    });
    if (thumbnailKey && file.thumbnail) {
      await putObject({
        key: storedStorageKey(thumbnailKey),
        body: file.thumbnail,
        contentType: "image/webp",
        contentLength: file.thumbnail.byteLength,
      });
    }
    if (originalKey && file.original) {
      await putObject({
        key: storedStorageKey(originalKey),
        body: file.original,
        contentType: file.uploadMediaType,
        contentLength: file.original.byteLength,
      });
    }
    const [ready] = await db
      .update(attachment)
      .set({ status: "ready" })
      .where(eq(attachment.id, reserved.id))
      .returning({ id: attachment.id });
    if (!ready) {
      // The user was deleted mid-upload and the row cascaded away.
      throw new Error("Attachment row vanished during upload.");
    }
  } catch (error) {
    await db.delete(attachment).where(eq(attachment.id, reserved.id));
    await deleteStoredObjects([{ storageKey, thumbnailKey, originalKey }]);
    throw error;
  }

  return {
    id: reserved.id,
    filename,
    mediaType: file.uploadMediaType,
    size: byteSize,
    pageCount: file.pageCount,
    truncated: file.truncated,
    width: file.width,
    height: file.height,
    animated: file.animated,
    hasThumbnail: thumbnailKey !== null,
  };
}

/** The file is one of this chat's: its own, or shared with it as a branch. */
export function attachmentInChat(chatId: string) {
  return or(
    eq(attachment.chatId, chatId),
    exists(
      db
        .select({ id: branchAttachment.attachmentId })
        .from(branchAttachment)
        .where(
          and(
            eq(branchAttachment.attachmentId, attachment.id),
            eq(branchAttachment.chatId, chatId),
          ),
        ),
    ),
  );
}

/**
 * A ready attachment owned by `userId` (and, with `chatId`, one of that
 * chat's), for serving; null otherwise.
 */
export async function findServableAttachment({
  id,
  userId,
  chatId,
}: {
  id: string;
  userId: string;
  chatId?: string;
}) {
  if (
    !isAttachmentId(id) ||
    (chatId !== undefined && !isAttachmentId(chatId))
  ) {
    return null;
  }
  const [row] = await db
    .select({
      storageKey: attachment.storageKey,
      thumbnailKey: attachment.thumbnailKey,
      originalKey: attachment.originalKey,
      filename: attachment.filename,
      mediaType: attachment.mediaType,
      byteSize: attachment.byteSize,
      contentHash: attachment.contentHash,
    })
    .from(attachment)
    .where(
      and(
        eq(attachment.id, id),
        eq(attachment.userId, userId),
        eq(attachment.status, "ready"),
        chatId === undefined ? undefined : attachmentInChat(chatId),
      ),
    );
  return row ?? null;
}

export type ServableAttachment = NonNullable<
  Awaited<ReturnType<typeof findServableAttachment>>
>;

/**
 * Delete one of the user's attachments that is not linked to a message yet
 * (removed from the composer). Linked attachments go with their chat.
 */
export async function deleteUnattachedAttachment({
  id,
  userId,
}: {
  id: string;
  userId: string;
}): Promise<"deleted" | "attached" | "not_found"> {
  if (!isAttachmentId(id)) {
    return "not_found";
  }
  const owned = and(eq(attachment.id, id), eq(attachment.userId, userId));
  const rows = await db
    .delete(attachment)
    .where(and(owned, isNull(attachment.messageId)))
    .returning(storedKeyColumns);
  if (rows.length > 0) {
    await deleteStoredObjects(rows);
    return "deleted";
  }
  const [linked] = await db
    .select({ id: attachment.id })
    .from(attachment)
    .where(owned);
  return linked ? "attached" : "not_found";
}

/**
 * Remove every stored attachment object of a user (account deletion; the
 * rows cascade with the user).
 */
export async function deleteAllUserAttachments(userId: string) {
  await deletePrefix(attachmentsPrefix(userId));
}
