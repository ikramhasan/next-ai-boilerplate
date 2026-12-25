import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { shareReport } from "@/db/schema/share";
import { resolveShareAccess, type ShareViewer } from "./access";
import { MAX_OPEN_REPORTS_PER_CHAT, type ShareReportReason } from "./limits";
import { isReportable } from "./viewer";

/*
 * Reporting a public link. Whoever can open one can report it, signed out
 * included (`POST /api/share/<id>/report` holds the abuse protection).
 * Admins read the reports at `/admin/reports`
 * (`src/lib/admin/share-reports.ts`); the owner never learns of them.
 */

/**
 * Store a report. False when there is nothing this viewer could report: no
 * access (the same for a missing share), not a public link, or their own.
 * Nothing about the reporter is stored.
 */
export async function reportShare(
  shareId: string,
  viewer: ShareViewer,
  report: { reason: ShareReportReason; note: string | null },
): Promise<boolean> {
  const resolved = await resolveShareAccess(shareId, viewer);
  if (!(resolved && isReportable(resolved.share, resolved.access))) {
    return false;
  }
  const { share } = resolved;
  const [open] = await db
    .select({ count: count() })
    .from(shareReport)
    .where(
      and(eq(shareReport.chatId, share.chatId), isNull(shareReport.resolvedAt)),
    );
  if ((open?.count ?? 0) < MAX_OPEN_REPORTS_PER_CHAT) {
    await db.insert(shareReport).values({
      chatId: share.chatId,
      leafMessageId: share.leafMessageId,
      reason: report.reason,
      note: report.note,
    });
  }
  return true;
}
