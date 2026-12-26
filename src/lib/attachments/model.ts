import "server-only";
import { createHash } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { attachment, branchAttachment } from "@/db/schema/attachment";
import { chat } from "@/db/schema/chat";
import { MAX_ATTACHMENTS_PER_MESSAGE } from "@/lib/attachments/limits";
import { deleteStoredObjects, storedKeyColumns } from "@/lib/attachments/store";
import {
  attachmentIdFromUrl as idFromUrl,
  isAttachmentId,
} from "@/lib/attachments/url";
import { storedStorageKey } from "@/lib/storage/keys";
import { getObject } from "@/lib/storage/s3";

/*
 * What the chat needs from attachments. A user message carries each file as
 * an AI SDK file part `{ type: "file", mediaType, filename, url }` with
 * `url: "/api/attachments/<id>"`; these functions turn that back into bytes
 * for Claude, check ownership before a run, link files to the saved message
 * and clean up when a chat is deleted. Every function takes the user id from
 * the caller's session and only ever touches that user's rows.
 */

/**
 * The attachment id in `/api/attachments/<id>`, or null for anything else
 * (absolute URLs, other paths, query strings, malformed ids).
 */
export function attachmentIdFromUrl(url: string): string | null {
  return idFromUrl(url);
}

export type AttachmentForModel = {
  data: Uint8Array;
  mediaType: string;
  filename: string;
  /** A PDF's pages, as counted at upload. */
  pageCount: number | null;
};

/**
 * The exact stored bytes of a ready attachment owned by `userId`, or null
 * when it does not exist, is not ready, or belongs to someone else. The bytes
 * are checked against the stored SHA-256, so every call returns identical
 * data (or throws if storage was corrupted).
 */
export async function loadAttachmentForModel({
  attachmentId,
  userId,
}: {
  attachmentId: string;
  userId: string;
}): Promise<AttachmentForModel | null> {
  if (!(isAttachmentId(attachmentId) && isAttachmentId(userId))) {
    return null;
  }
  const [row] = await db
    .select({
      storageKey: attachment.storageKey,
      mediaType: attachment.mediaType,
      filename: attachment.filename,
      byteSize: attachment.byteSize,
      contentHash: attachment.contentHash,
      pageCount: attachment.pageCount,
    })
    .from(attachment)
    .where(
      and(
        eq(attachment.id, attachmentId),
        eq(attachment.userId, userId),
        eq(attachment.status, "ready"),
      ),
    );
  if (!row) {
    return null;
  }
  const object = await getObject(storedStorageKey(row.storageKey));
  if (!object) {
    return null;
  }
  const data = new Uint8Array(await new Response(object.body).arrayBuffer());
  const hash = createHash("sha256").update(data).digest("hex");
  if (data.byteLength !== row.byteSize || hash !== row.contentHash) {
    throw new Error(`Attachment ${attachmentId} does not match its hash.`);
  }
  return {
    data,
    mediaType: row.mediaType,
    filename: row.filename,
    pageCount: row.pageCount,
  };
}

/**
 * True when every id is a well-formed attachment id of a ready attachment
 * owned by `userId`, the ids are distinct, and there are at most
 * `MAX_ATTACHMENTS_PER_MESSAGE`. Call before starting a run. Already linked
 * attachments (earlier messages of the same user) also pass, so a
 * regenerated or edited message can re-send them.
 */
export async function verifyAttachmentsOwned({
  attachmentIds,
  userId,
}: {
  attachmentIds: readonly string[];
  userId: string;
}): Promise<boolean> {
  if (attachmentIds.length === 0) {
    return true;
  }
  const unique = new Set(attachmentIds);
  if (
    unique.size !== attachmentIds.length ||
    unique.size > MAX_ATTACHMENTS_PER_MESSAGE ||
    !isAttachmentId(userId) ||
    !attachmentIds.every(isAttachmentId)
  ) {
    return false;
  }
  const rows = await db
    .select({ id: attachment.id })
    .from(attachment)
    .where(
      and(
        inArray(attachment.id, [...unique]),
        eq(attachment.userId, userId),
        eq(attachment.status, "ready"),
      ),
    );
  return rows.length === unique.size;
}

export type ConversationAttachmentTotals = {
  /** Bytes the model reads (`byteSize`), every reference counted. */
  bytes: number;
  /** Pages of the PDFs among them (`pageCount`; null counts as 0). */
  pages: number;
};

/**
 * What a conversation's attachments add up to as the model reads them, for
 * the per-request budget (`MAX_CONVERSATION_*` in `limits.ts`). Takes every
 * reference in the history, repeats included (a file sent twice is sent to
 * the model twice), and counts only ready rows owned by `userId`: anything
 * else is never sent.
 */
export async function conversationAttachmentTotals({
  attachmentIds,
  userId,
}: {
  attachmentIds: readonly string[];
  userId: string;
}): Promise<ConversationAttachmentTotals> {
  const ids = attachmentIds.filter(isAttachmentId);
  if (ids.length === 0 || !isAttachmentId(userId)) {
    return { bytes: 0, pages: 0 };
  }
  const rows = await db
    .select({
      id: attachment.id,
      byteSize: attachment.byteSize,
      pageCount: attachment.pageCount,
    })
    .from(attachment)
    .where(
      and(
        inArray(attachment.id, [...new Set(ids)]),
        eq(attachment.userId, userId),
        eq(attachment.status, "ready"),
      ),
    );
  const byId = new Map(rows.map((row) => [row.id, row]));
  let bytes = 0;
  let pages = 0;
  for (const id of ids) {
    const row = byId.get(id);
    bytes += row?.byteSize ?? 0;
    pages += row?.pageCount ?? 0;
  }
  return { bytes, pages };
}

/**
 * Attach the user's still-unattached, ready attachments to a saved message.
 * Attachments that are already linked (to this or another message), not
 * ready, missing or someone else's are left alone. Returns the ids that were
 * linked by this call. Once linked, an attachment can no longer be deleted by
 * `DELETE /api/attachments/<id>` or the stale-upload cleanup; it goes with
 * its chat (`deleteChatAttachments`) or the account.
 */
export async function linkAttachmentsToMessage({
  attachmentIds,
  chatId,
  messageId,
  userId,
}: {
  attachmentIds: readonly string[];
  chatId: string;
  messageId: string;
  userId: string;
}): Promise<string[]> {
  const ids = [...new Set(attachmentIds)].filter(isAttachmentId);
  if (
    ids.length === 0 ||
    !isAttachmentId(userId) ||
    !isAttachmentId(chatId) ||
    !isAttachmentId(messageId)
  ) {
    return [];
  }
  const rows = await db
    .update(attachment)
    .set({ chatId, messageId })
    .where(
      and(
        inArray(attachment.id, ids),
        eq(attachment.userId, userId),
        eq(attachment.status, "ready"),
        isNull(attachment.messageId),
      ),
    )
    .returning({ id: attachment.id });
  return rows.map((row) => row.id);
}

/**
 * Delete every attachment linked to one of the user's chats: rows and stored
 * objects. Call it when the chat is deleted (the rows have no foreign key to
 * the chat). A file a branch still uses moves to that branch instead.
 * Returns how many attachments were removed.
 */
export async function deleteChatAttachments({
  chatId,
  userId,
}: {
  chatId: string;
  userId: string;
}): Promise<number> {
  if (!(isAttachmentId(chatId) && isAttachmentId(userId))) {
    return 0;
  }
  const rows = await db.transaction(async (tx) => {
    const mine = and(
      eq(attachment.chatId, chatId),
      eq(attachment.userId, userId),
    );
    const uses = () =>
      tx
        .select({
          attachmentId: branchAttachment.attachmentId,
          chatId: branchAttachment.chatId,
          messageId: branchAttachment.messageId,
        })
        .from(branchAttachment)
        .innerJoin(attachment, eq(attachment.id, branchAttachment.attachmentId))
        .where(mine);
    // The branches' chats are locked, never their rows here: a branch being
    // deleted cascades over those in its own order, which could deadlock.
    // One already being deleted is waited for with nothing held, and is
    // gone from the second read; the others stay until this commits.
    const branches = [...new Set((await uses()).map((use) => use.chatId))];
    if (branches.length > 0) {
      await tx
        .select({ id: chat.id })
        .from(chat)
        .where(inArray(chat.id, branches))
        .orderBy(asc(chat.id))
        .for("key share");
    }
    const heirs = new Map((await uses()).map((use) => [use.attachmentId, use]));
    for (const heir of heirs.values()) {
      await tx
        .update(attachment)
        .set({ chatId: heir.chatId, messageId: heir.messageId })
        .where(eq(attachment.id, heir.attachmentId));
      await tx
        .delete(branchAttachment)
        .where(
          and(
            eq(branchAttachment.attachmentId, heir.attachmentId),
            eq(branchAttachment.chatId, heir.chatId),
          ),
        );
    }
    return tx.delete(attachment).where(mine).returning(storedKeyColumns);
  });
  await deleteStoredObjects(rows);
  return rows.length;
}
