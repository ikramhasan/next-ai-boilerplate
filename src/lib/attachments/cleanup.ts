import "server-only";
import { and, inArray, isNull, lt } from "drizzle-orm";
import { db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { UNATTACHED_TTL_MS } from "@/lib/attachments/limits";
import { deleteStoredObjects } from "@/lib/attachments/store";

/*
 * Scheduled maintenance. Nothing calls this from a request; run it hourly
 * from whatever scheduler the deployment has (a Workflow SDK scheduled
 * workflow, a platform cron hitting an internal route protected by a
 * secret, or a system cron running a script).
 */

const CLEANUP_BATCH = 500;

/**
 * Remove attachments that were never linked to a message (abandoned in the
 * composer, or uploads that died half-way) and are older than
 * `olderThanMs` (default a day): rows first, then objects. Run it hourly
 * from a scheduler; it is safe to run concurrently and against a live app (a
 * row is either linked or deleted, never both). Returns how many were
 * removed.
 */
export async function cleanupUnattachedAttachments({
  olderThanMs = UNATTACHED_TTL_MS,
}: {
  olderThanMs?: number;
} = {}): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanMs);
  let removed = 0;
  for (;;) {
    const candidates = db
      .select({ id: attachment.id })
      .from(attachment)
      .where(
        and(isNull(attachment.messageId), lt(attachment.createdAt, cutoff)),
      )
      .limit(CLEANUP_BATCH)
      .for("update", { skipLocked: true });
    const rows = await db
      .delete(attachment)
      .where(
        and(inArray(attachment.id, candidates), isNull(attachment.messageId)),
      )
      .returning({
        storageKey: attachment.storageKey,
        thumbnailKey: attachment.thumbnailKey,
      });
    await deleteStoredObjects(rows);
    removed += rows.length;
    if (rows.length < CLEANUP_BATCH) {
      return removed;
    }
  }
}
