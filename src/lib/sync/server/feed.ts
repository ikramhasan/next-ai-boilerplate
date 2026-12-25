import "server-only";
import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { chat } from "@/db/schema/chat";
import { chatShare } from "@/db/schema/share";
import { syncCursor, syncState } from "@/db/schema/sync";
import { env } from "@/env";
import {
  type ChatSummary,
  SHARE_PUBLIC,
  sharingOf,
  summaryOf,
} from "@/lib/ai/chat/data";
import type { SessionUser } from "@/lib/auth/session";
import {
  type PullResponse,
  SYNC_PAGE_SIZE,
  SYNC_PROTOCOL,
  type SyncChat,
} from "@/lib/sync/protocol";

/*
 * The pull: everything of the user's that changed after a version. The
 * versions are stamped at commit by the deferred triggers of
 * `drizzle/0025_sync-triggers.sql`, in commit order, so a replica that
 * pulls from its cursor never misses a change: anything committed later
 * gets a larger version.
 */

export type SyncViewer = Pick<SessionUser, "id" | "isAdmin">;

/** The entity `sync_state` rows of chats carry. */
const CHAT_ENTITY = "chat";

export interface SyncVersions {
  version: number;
  contentVersion: number;
}

/** A chat as the list shows it, with its versions, dates as ISO strings. */
export function toSyncChat(
  summary: ChatSummary,
  versions: SyncVersions,
): SyncChat {
  return {
    ...summary,
    createdAt: summary.createdAt.toISOString(),
    lastMessageAt: summary.lastMessageAt.toISOString(),
    version: versions.version,
    contentVersion: versions.contentVersion,
  };
}

/**
 * Changes when everything local must go: the protocol, the operator's
 * `SYNC_EPOCH`, and whether the viewer is an admin (admins' messages carry
 * full usage, everyone else's are redacted).
 */
function syncEpoch(user: SyncViewer): string {
  return `${SYNC_PROTOCOL}.${env.SYNC_EPOCH}.${user.isAdmin ? "a" : "u"}`;
}

/** One chat's versions (0 and 0 when it has no `sync_state` row). */
export async function readChatVersions(
  userId: string,
  chatId: string,
): Promise<SyncVersions> {
  const [row] = await db
    .select({
      version: syncState.version,
      contentVersion: syncState.contentVersion,
    })
    .from(syncState)
    .where(
      and(
        eq(syncState.userId, userId),
        eq(syncState.entity, CHAT_ENTITY),
        eq(syncState.entityId, chatId),
      ),
    );
  return row ?? { version: 0, contentVersion: 0 };
}

interface ChangedRow extends SyncVersions {
  entityId: string;
  deleted: boolean;
  chat: typeof chat.$inferSelect | null;
  sharePublic: boolean | null;
}

/** A page of `sync_state` rows as chats and deleted ids. */
function changesOf(rows: readonly ChangedRow[]) {
  const chats: SyncChat[] = [];
  const deleted: string[] = [];
  for (const row of rows) {
    // A live state without its chat row is a deletion all the same.
    if (row.deleted || !row.chat) {
      deleted.push(row.entityId);
    } else {
      chats.push(
        toSyncChat(summaryOf(row.chat, sharingOf(row.sharePublic)), row),
      );
    }
  }
  return { chats, deleted };
}

/**
 * What changed after `since`, at most `SYNC_PAGE_SIZE` chats (`more` asks
 * for the rest). One read-only REPEATABLE READ transaction: the cursor and
 * the rows come from the same snapshot.
 */
export async function pullChanges(
  user: SyncViewer,
  since: number,
): Promise<PullResponse> {
  return db.transaction(
    async (tx) => {
      const [cursor] = await tx
        .select({ version: syncCursor.version, floor: syncCursor.floor })
        .from(syncCursor)
        .where(eq(syncCursor.userId, user.id));
      const current = cursor?.version ?? 0;
      const floor = cursor?.floor ?? 0;
      // Ahead of the database (it went back: a restore), or behind a pruned
      // tombstone (a deletion it can no longer learn of): start again.
      const reset = since > current || (since > 0 && since < floor);
      const from = reset ? 0 : since;
      const rows = await tx
        .select({
          entityId: syncState.entityId,
          version: syncState.version,
          contentVersion: syncState.contentVersion,
          deleted: syncState.deleted,
          chat,
          sharePublic: SHARE_PUBLIC,
        })
        .from(syncState)
        .leftJoin(
          chat,
          and(eq(chat.id, syncState.entityId), eq(chat.userId, user.id)),
        )
        .leftJoin(chatShare, eq(chatShare.chatId, chat.id))
        .where(
          and(
            eq(syncState.userId, user.id),
            eq(syncState.entity, CHAT_ENTITY),
            gt(syncState.version, from),
            // From nothing there is nothing to delete.
            from === 0 ? eq(syncState.deleted, false) : undefined,
          ),
        )
        .orderBy(asc(syncState.version))
        .limit(SYNC_PAGE_SIZE + 1);
      const more = rows.length > SYNC_PAGE_SIZE;
      const page = rows.slice(0, SYNC_PAGE_SIZE);
      const { chats, deleted } = changesOf(page);
      return {
        userId: user.id,
        epoch: syncEpoch(user),
        persist: env.SYNC_PERSISTENCE,
        reset,
        cursor: more ? (page.at(-1)?.version ?? current) : current,
        chats,
        deleted,
        more,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/**
 * The sidebar's first `limit` chats (unarchived, in the list's order) with
 * their versions, for the server render to seed a replica before its
 * first pull. Rows and versions come from one snapshot, so a row is never
 * older than the version it is filed under.
 */
export async function listSeedChats(
  userId: string,
  limit: number,
): Promise<SyncChat[]> {
  return db.transaction(
    async (tx) => {
      const pinnedRank = sql<number>`(case when ${chat.pinnedAt} is null then 1 else 0 end)`;
      const rows = await tx
        .select({
          chat,
          sharePublic: SHARE_PUBLIC,
          version: syncState.version,
          contentVersion: syncState.contentVersion,
        })
        .from(chat)
        .innerJoin(
          syncState,
          and(
            eq(syncState.userId, userId),
            eq(syncState.entity, CHAT_ENTITY),
            eq(syncState.entityId, chat.id),
          ),
        )
        .leftJoin(chatShare, eq(chatShare.chatId, chat.id))
        .where(and(eq(chat.userId, userId), isNull(chat.archivedAt)))
        .orderBy(asc(pinnedRank), desc(chat.lastMessageAt), desc(chat.id))
        .limit(limit);
      return rows.map((row) =>
        toSyncChat(summaryOf(row.chat, sharingOf(row.sharePublic)), row),
      );
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

/**
 * Whether the user's feed holds a tombstone for this chat: a deleted chat
 * of theirs (a retried delete is then done, not missing).
 */
export async function hasChatTombstone(
  userId: string,
  chatId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ found: sql<number>`1` })
    .from(syncState)
    .where(
      and(
        eq(syncState.userId, userId),
        eq(syncState.entity, CHAT_ENTITY),
        eq(syncState.entityId, chatId),
        eq(syncState.deleted, true),
      ),
    );
  return row !== undefined;
}
