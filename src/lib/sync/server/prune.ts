import "server-only";
import { and, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { syncCursor, syncState } from "@/db/schema/sync";
import { SYNC_TOMBSTONE_RETENTION_MS } from "./limits";

/*
 * Tombstones of deleted chats are kept for `SYNC_TOMBSTONE_RETENTION_MS`,
 * long enough for every replica in use to have pulled them. Pruning one
 * raises its user's `floor` to its version: a replica whose cursor is
 * below the floor may have missed it, and starts again (`reset`).
 */

/** Remove old tombstones, one user at a time; returns how many. */
export async function pruneSyncTombstones(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - SYNC_TOMBSTONE_RETENTION_MS);
  const users = await db
    .selectDistinct({ userId: syncState.userId })
    .from(syncState)
    .where(and(eq(syncState.deleted, true), lt(syncState.updatedAt, cutoff)));
  let removed = 0;
  for (const { userId } of users) {
    removed += await pruneUser(userId, cutoff);
  }
  return removed;
}

/**
 * The user's cursor row first, as `sync_touch` takes it: a chat id that
 * comes back to life while it is pruned cannot deadlock with this, and the
 * floor and the deletion commit together.
 */
async function pruneUser(userId: string, cutoff: Date): Promise<number> {
  return db.transaction(async (tx) => {
    await tx
      .select({ userId: syncCursor.userId })
      .from(syncCursor)
      .where(eq(syncCursor.userId, userId))
      .for("update");
    const result = await tx.execute<{ removed: string }>(sql`
      with removed as (
        delete from ${syncState}
        where ${syncState.userId} = ${userId}
          and ${syncState.deleted}
          and ${syncState.updatedAt} < ${cutoff}
        returning ${syncState.version}
      ), raised as (
        update ${syncCursor}
        set floor = greatest(${syncCursor.floor}, (select max(version) from removed))
        where ${syncCursor.userId} = ${userId}
          and exists (select 1 from removed)
      )
      select count(*) as removed from removed
    `);
    return Number(result.rows[0]?.removed ?? 0);
  });
}
