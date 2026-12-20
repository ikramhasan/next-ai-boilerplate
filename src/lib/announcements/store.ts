import "server-only";
import { and, eq, isNull, notExists, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { announcement, announcementDismissal } from "@/db/schema/announcement";
import { type AnnouncementView, announcementText } from "./types";

/*
 * The user's side of announcements: the live one they have not dismissed,
 * and dismissing it. Read per request (the app layout's banner slot), no
 * cache: a published or ended announcement shows on the next page load.
 * Admin writes live in `src/lib/admin/announcements.ts`.
 */

/** The live announcement in the viewer's language, unless they closed it. */
export async function getAnnouncementForUser(
  userId: string,
  locale: string,
): Promise<AnnouncementView | null> {
  const [row] = await db
    .select({
      id: announcement.id,
      messages: announcement.messages,
      linkUrl: announcement.linkUrl,
      tone: announcement.tone,
    })
    .from(announcement)
    .where(
      and(
        isNull(announcement.endedAt),
        notExists(
          db
            .select({ one: sql`1` })
            .from(announcementDismissal)
            .where(
              and(
                eq(announcementDismissal.announcementId, announcement.id),
                eq(announcementDismissal.userId, userId),
              ),
            ),
        ),
      ),
    )
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    text: announcementText(row.messages, locale),
    linkUrl: row.linkUrl,
    tone: row.tone,
  };
}

/**
 * Close an announcement's banner for this account, on every device. Any
 * announcement id, live or ended, is accepted (closing one that just
 * ended is harmless); a missing id does nothing. Idempotent.
 */
export async function dismissAnnouncement(
  userId: string,
  announcementId: string,
): Promise<void> {
  await db.execute(sql`
    insert into ${announcementDismissal} (user_id, announcement_id)
    select ${userId}, ${announcement.id} from ${announcement}
    where ${announcement.id} = ${announcementId}
    on conflict (user_id, announcement_id) do nothing
  `);
}
