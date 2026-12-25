import "server-only";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { chat, message } from "@/db/schema/chat";
import { chatShare, chatShareRecipient } from "@/db/schema/share";
import { messagePath, toUIMessage } from "@/lib/ai/chat/chat-store";
import {
  attachmentInChat,
  type ServableAttachment,
} from "@/lib/attachments/store";
import { attachmentUrl, isAttachmentId } from "@/lib/attachments/url";
import {
  invitedEmailOf,
  type ResolvedShare,
  resolveShareAccess,
  type ShareViewer,
  shareIdOf,
  shareIsLive,
} from "./access";
import { sharedMessage } from "./shared-message";
import type { ShareAccess, SharedChat, SharedWithMeItem } from "./types";

/*
 * The viewer's side of sharing: the shared page, its images and "shared
 * with me". Access is `resolveShareAccess` (`access.ts`), or for the lists
 * its SQL fragments; what leaves is the shared-view sanitiser
 * (`shared-message.ts`).
 */

/** Public links can be reported, by anyone but the owner. */
export function isReportable(
  share: ResolvedShare,
  access: ShareAccess,
): boolean {
  return share.isPublic && access !== "owner";
}

/** "Shared with me" lists at most this many shares, newest first. */
const SHARED_WITH_ME_LIMIT = 100;

/**
 * The shared chat as `viewer` may see it: the snapshot's branch, root
 * first, through the sanitiser. Null when there is no access (missing,
 * malformed, taken down, banned owner, not invited, not public: all the same).
 */
export async function loadSharedChat(
  shareId: string,
  viewer: ShareViewer,
): Promise<SharedChat | null> {
  const resolved = await resolveShareAccess(shareId, viewer);
  if (!resolved) {
    return null;
  }
  const { share, access } = resolved;
  const path = await messagePath(share.chatId, share.leafMessageId);
  return {
    shareId: share.id,
    title: share.chatTitle,
    snapshotAt: share.snapshotAt.toISOString(),
    access,
    // The owner's own chat: they may open it. Nobody else learns its id.
    ...(access === "owner" ? { chatId: share.chatId } : {}),
    sharedByName: access === "public" ? null : share.ownerName,
    reportable: isReportable(share, access),
    messages: path.map((row) => sharedMessage(toUIMessage(row), share.id)),
  };
}

/**
 * The viewer opened the share: stamp their recipient row the first time
 * (clears "new" in their list). One idempotent update; a no-op for the
 * owner, a public viewer, and anyone not invited.
 */
export async function markShareViewed(
  shareId: string,
  viewer: ShareViewer,
): Promise<void> {
  const id = shareIdOf(shareId);
  const email = invitedEmailOf(viewer);
  if (!(viewer && email && id)) {
    return;
  }
  await db.execute(sql`
    update ${chatShareRecipient} set viewed_at = now()
    from ${chatShare}
    where ${chatShareRecipient.shareId} = ${chatShare.id}
      and ${chatShare.id} = ${id}
      and ${chatShare.userId} <> ${viewer.id}
      and ${chatShareRecipient.email} = ${email}
      and ${chatShareRecipient.viewedAt} is null
      and ${shareIsLive()}
  `);
}

/** The shares the viewer's verified address was invited to (not their own). */
function invitedTo(viewer: ShareViewer) {
  const email = invitedEmailOf(viewer);
  if (!(viewer && email)) {
    return null;
  }
  return and(
    eq(chatShareRecipient.email, email),
    ne(chatShare.userId, viewer.id),
    shareIsLive(),
  );
}

/**
 * "Shared with me": the shares the viewer was invited to, newest invitation
 * first, at most 100. Empty for a signed-out or unverified viewer. Public
 * shares the viewer merely opened are not listed.
 */
export async function listSharedWithMe(
  viewer: ShareViewer,
): Promise<SharedWithMeItem[]> {
  const where = invitedTo(viewer);
  if (!where) {
    return [];
  }
  const rows = await db
    .select({
      shareId: chatShare.id,
      title: chat.title,
      sharedByName: user.name,
      sharedAt: chatShareRecipient.createdAt,
      viewedAt: chatShareRecipient.viewedAt,
    })
    .from(chatShareRecipient)
    .innerJoin(chatShare, eq(chatShare.id, chatShareRecipient.shareId))
    .innerJoin(chat, eq(chat.id, chatShare.chatId))
    .innerJoin(user, eq(user.id, chatShare.userId))
    .where(where)
    .orderBy(desc(chatShareRecipient.createdAt), desc(chatShareRecipient.id))
    .limit(SHARED_WITH_ME_LIMIT);
  return rows.map((row) => ({
    shareId: row.shareId,
    title: row.title,
    sharedByName: row.sharedByName,
    sharedAt: row.sharedAt.toISOString(),
    isNew: row.viewedAt === null,
  }));
}

/** How many shares in "shared with me" the viewer has not opened (a badge). */
export async function countNewSharedWithMe(
  viewer: ShareViewer,
): Promise<number> {
  const where = invitedTo(viewer);
  if (!where) {
    return 0;
  }
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(chatShareRecipient)
    .innerJoin(chatShare, eq(chatShare.id, chatShareRecipient.shareId))
    .where(and(where, sql`${chatShareRecipient.viewedAt} is null`));
  return row?.count ?? 0;
}

/**
 * An image of a share, for its viewers (`resolveShareAccess` granted the
 * share first): one of the owner's ready, re-encoded WebP images of the
 * share's chat that a message on the snapshot's path shows. Null for
 * anything else: documents, images of later messages or other branches,
 * other chats, malformed ids.
 */
export async function findSharedImage(
  share: ResolvedShare,
  attachmentId: string,
): Promise<ServableAttachment | null> {
  if (!isAttachmentId(attachmentId)) {
    return null;
  }
  // The file part a message on the path carries for this image.
  const shown = JSON.stringify([
    { type: "file", url: attachmentUrl(attachmentId) },
  ]);
  // Or the answer on the path that made it (`saveFile`).
  const made = JSON.stringify([
    { type: "tool-saveFile", output: { url: attachmentUrl(attachmentId) } },
  ]);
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
        eq(attachment.id, attachmentId),
        eq(attachment.userId, share.ownerId),
        attachmentInChat(share.chatId),
        eq(attachment.status, "ready"),
        eq(attachment.mediaType, "image/webp"),
        sql`${attachment.originalKey} is null`,
        sql`exists (
          with recursive path as (
            select ${message.id} as id, ${message.parentId} as parent_id, 0 as depth
            from ${message}
            where ${message.id} = ${share.leafMessageId}
              and ${message.chatId} = ${share.chatId}
            union all
            select m.id, m.parent_id, path.depth + 1
            from ${message} m
            join path on m.id = path.parent_id
            where m.chat_id = ${share.chatId} and path.depth < 10000
          )
          select 1 from path
          join ${message} shown on shown.id = path.id
          where shown.parts @> ${shown}::jsonb
            or shown.parts @> ${made}::jsonb
        )`,
      ),
    );
  return row ?? null;
}
