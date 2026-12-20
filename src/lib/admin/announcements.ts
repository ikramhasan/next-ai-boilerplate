import "server-only";
import { isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { announcement } from "@/db/schema/announcement";
import type {
  AnnouncementMessages,
  AnnouncementTone,
} from "@/lib/announcements/types";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { insertAdminEvent, requestOrigin } from "./audit";

/*
 * The admin's side of announcements (AGENTS.md "Announcements"): the live
 * one, publishing (which ends the one before) and ending. Each change and
 * its `admin_event` row are one transaction under one advisory lock, so
 * two admins publishing at once leave exactly one live announcement (the
 * partial unique index `announcement_one_live_key` would refuse a second).
 * Input is validated by the action (`actions.ts`).
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface LiveAnnouncement {
  id: string;
  messages: AnnouncementMessages;
  linkUrl: string | null;
  tone: AnnouncementTone;
  publishedAt: Date;
}

const LIVE_COLUMNS = {
  id: announcement.id,
  messages: announcement.messages,
  linkUrl: announcement.linkUrl,
  tone: announcement.tone,
  publishedAt: announcement.publishedAt,
};

async function lockAnnouncements(tx: Transaction): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended('announcement', 0))`,
  );
}

async function endLive(
  tx: Transaction,
  admin: AdminContext,
): Promise<{ id: string } | null> {
  const [ended] = await tx
    .update(announcement)
    .set({ endedAt: new Date(), endedBy: admin.user.id })
    .where(isNull(announcement.endedAt))
    .returning({ id: announcement.id });
  return ended ?? null;
}

/** The announcement users see now, or null. */
export async function getLiveAnnouncement(
  admin: AdminContext,
): Promise<LiveAnnouncement | null> {
  assertAdmin(admin);
  const [row] = await db
    .select(LIVE_COLUMNS)
    .from(announcement)
    .where(isNull(announcement.endedAt))
    .limit(1);
  return row ?? null;
}

export interface PublishAnnouncementInput {
  messages: AnnouncementMessages;
  linkUrl: string | null;
  tone: AnnouncementTone;
}

/**
 * Show a new announcement to every signed-in user, replacing the live one.
 * Everyone sees it, including those who closed the one before.
 */
export async function publishAnnouncement(
  admin: AdminContext,
  input: PublishAnnouncementInput,
): Promise<{ id: string }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    await lockAnnouncements(tx);
    const replaced = await endLive(tx, admin);
    const [row] = await tx
      .insert(announcement)
      .values({
        messages: input.messages,
        linkUrl: input.linkUrl,
        tone: input.tone,
        publishedBy: admin.user.id,
      })
      .returning({ id: announcement.id });
    if (!row) {
      throw new Error("announcement insert returned no row");
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "announcement.publish",
      details: {
        announcementId: row.id,
        replacedId: replaced?.id ?? null,
        tone: input.tone,
        messages: input.messages,
        linkUrl: input.linkUrl,
      },
    });
    return { id: row.id };
  });
}

/** Take the live announcement down. Nothing live: `{ ended: false }`. */
export async function endAnnouncement(
  admin: AdminContext,
): Promise<{ ended: boolean }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    await lockAnnouncements(tx);
    const ended = await endLive(tx, admin);
    if (!ended) {
      return { ended: false };
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "announcement.end",
      details: { announcementId: ended.id },
    });
    return { ended: true };
  });
}
