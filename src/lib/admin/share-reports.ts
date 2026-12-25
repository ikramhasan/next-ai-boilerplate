import "server-only";
import { and, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { chat } from "@/db/schema/chat";
import { chatShare, shareReport } from "@/db/schema/share";
import { ActionError } from "@/lib/auth/action";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { localOnly, log } from "@/lib/log";
import type { ShareReportReason } from "@/lib/sharing/limits";
import { sendShareRemovedNotice } from "@/lib/sharing/notices";
import { insertAdminEvent, requestOrigin } from "./audit";
import type { AdminReportFilters } from "./filters";
import { lockTarget } from "./mutations";

/*
 * Reported public links, for admins (`/admin/reports`): the only place an
 * admin learns anything about a share, and only of a chat somebody
 * reported. A report and its note are addressed to the people running the
 * app, so reading them writes no audit row, like feedback. Nothing of the
 * conversation is here (no title, no text, not who was invited):
 * `admin-content.test.ts` holds this module to that. The conversation is
 * one click away in the audited chat view.
 *
 * A chat's open reports are one entry and are settled together: its link is
 * taken down, or they are dismissed. A takedown marks the share
 * (`taken_down_at`); `resolveShareAccess` refuses it from that moment, for
 * the page and its images, and the owner can neither stop nor share again
 * until an admin puts it back.
 */

export interface AdminReportOwner {
  id: string;
  name: string;
  email: string;
}

/** The chat's link as it is now (`none`: the owner stopped sharing). */
export type AdminReportLink = "public" | "restricted" | "removed" | "none";

export interface AdminReportEntry {
  /** Newest first. ISO dates. */
  reports: {
    id: string;
    reason: ShareReportReason;
    note: string | null;
    at: string;
  }[];
  owner: AdminReportOwner;
  chatId: string;
  /** The last message the newest reporter saw, for the audited view. */
  messageId: string;
  link: AdminReportLink;
  /** These reports ended in the takedown now in force: it can be undone. */
  restorable: boolean;
  /** Null while open. */
  resolvedAt: Date | null;
}

export interface AdminReportList {
  rows: AdminReportEntry[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function linkOf(row: {
  isPublic: boolean | null;
  takenDownAt: Date | null;
}): AdminReportLink {
  if (row.isPublic === null) {
    return "none";
  }
  if (row.takenDownAt !== null) {
    return "removed";
  }
  return row.isPublic ? "public" : "restricted";
}

/** Reported chats, one entry per decision, newest first, one page. */
export async function listShareReports(
  admin: AdminContext,
  filters: AdminReportFilters,
): Promise<AdminReportList> {
  assertAdmin(admin);
  const where =
    filters.status === "open"
      ? isNull(shareReport.resolvedAt)
      : eq(shareReport.resolution, filters.status);
  const entry = [shareReport.chatId, shareReport.resolvedAt] as const;
  const entries = db
    .select({ chatId: shareReport.chatId })
    .from(shareReport)
    .where(where)
    .groupBy(...entry)
    .as("entries");
  const [totals] = await db.select({ total: count() }).from(entries);
  const total = totals?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);
  const newest = sql`max(${shareReport.createdAt})`;
  const rows = await db
    .select({
      chatId: shareReport.chatId,
      resolvedAt: shareReport.resolvedAt,
      reports: sql<AdminReportEntry["reports"]>`json_agg(json_build_object(
        'id', ${shareReport.id},
        'reason', ${shareReport.reason},
        'note', ${shareReport.note},
        'at', ${shareReport.createdAt}
      ) order by ${shareReport.createdAt} desc)`,
      messageId: sql<string>`(array_agg(
        ${shareReport.leafMessageId} order by ${shareReport.createdAt} desc
      ))[1]`,
      owner: { id: user.id, name: user.name, email: user.email },
      isPublic: chatShare.isPublic,
      takenDownAt: chatShare.takenDownAt,
      restorable: sql<boolean>`coalesce(bool_or(${IS_IN_FORCE}), false)`,
    })
    .from(shareReport)
    .innerJoin(chat, eq(chat.id, shareReport.chatId))
    .innerJoin(user, eq(user.id, chat.userId))
    .leftJoin(chatShare, eq(chatShare.chatId, shareReport.chatId))
    .where(where)
    .groupBy(...entry, user.id, chatShare.id)
    .orderBy(
      sql`coalesce(${shareReport.resolvedAt}, ${newest}) desc`,
      shareReport.chatId,
    )
    .limit(filters.pageSize)
    .offset((page - 1) * filters.pageSize);
  return {
    rows: rows.map(({ isPublic, takenDownAt, ...row }) => ({
      ...row,
      link: linkOf({ isPublic, takenDownAt }),
    })),
    total,
    page,
    pageSize: filters.pageSize,
    pageCount,
  };
}

/** How many reported chats wait for a decision (the navigation's count). */
export async function countOpenShareReports(
  admin: AdminContext,
): Promise<number> {
  assertAdmin(admin);
  const [row] = await db
    .select({
      total: sql<number>`count(distinct ${shareReport.chatId})::int`,
    })
    .from(shareReport)
    .where(isNull(shareReport.resolvedAt));
  return row?.total ?? 0;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The owner of a chat somebody reported; anything else does not exist. */
async function reportedOwner(chatId: string): Promise<string> {
  const [row] = await db
    .select({ ownerId: chat.userId })
    .from(shareReport)
    .innerJoin(chat, eq(chat.id, shareReport.chatId))
    .where(eq(shareReport.chatId, chatId))
    .limit(1);
  if (!row) {
    throw new ActionError(404, "admin.errors.reportsSettled");
  }
  return row.ownerId;
}

/**
 * The chat and every chat branched off it, at any depth: they hold the same
 * messages up to where they part.
 */
function withBranches(chatId: string) {
  return sql`${chatShare.chatId} in (
    with recursive copies as (
      select ${chatId}::uuid as id
      union
      select c.id from ${chat} c join copies on c.branched_from_chat_id = copies.id
    )
    select id from copies
  )`;
}

/**
 * SQL: the report was settled by the takedown now in force on its chat's
 * link (both times are that transaction's `now()`, compared in the database:
 * a `Date` would lose the microseconds). Not by an earlier one that was
 * undone, nor when the link went down with the chat it was branched off.
 */
const IS_IN_FORCE = sql<boolean>`(
  ${shareReport.resolution} = 'removed'
  and ${shareReport.resolvedAt} = ${chatShare.takenDownAt}
)`;

/** The share went down in the same takedown as this chat's (itself included). */
function wentDownWith(chatId: string) {
  return sql`${chatShare.takenDownAt} = (
    select own.taken_down_at from ${chatShare} own
    where own.chat_id = ${chatId}
  )`;
}

/** Settle the chat's open reports (`only`: just these); how many. */
async function settle(
  tx: Transaction,
  chatId: string,
  resolution: "removed" | "dismissed",
  only?: readonly string[],
): Promise<number> {
  const settled = await tx
    .update(shareReport)
    .set({ resolution, resolvedAt: sql`now()` })
    .where(
      and(
        eq(shareReport.chatId, chatId),
        isNull(shareReport.resolvedAt),
        only ? inArray(shareReport.id, [...only]) : undefined,
      ),
    )
    .returning({ id: shareReport.id });
  return settled.length;
}

/**
 * Take down the link of a reported chat: public or invited only, it opens
 * for nobody from the next request on, and neither do links of chats
 * branched off it. All get the same `taken_down_at` (the transaction's
 * time), which is how `restoreShare` finds them again. The owner gets an email, sent after
 * the commit; one that fails is logged (their own list says it as well).
 */
export async function takeDownShare(
  admin: AdminContext,
  input: { chatId: string },
): Promise<{ removed: true }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const ownerId = await reportedOwner(input.chatId);
  const withOthers = await db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, ownerId);
    const [share] = await tx
      .select({ isPublic: chatShare.isPublic })
      .from(chatShare)
      .where(
        and(
          eq(chatShare.chatId, input.chatId),
          eq(chatShare.userId, target.id),
        ),
      )
      .for("update");
    const reports = await settle(tx, input.chatId, "removed");
    if (!share) {
      throw new ActionError(404, "admin.errors.linkGone");
    }
    // Every takedown settles a report at its own time: that is what makes
    // it possible to undo (`IS_IN_FORCE`). Somebody else may have been here.
    if (reports === 0) {
      throw new ActionError(404, "admin.errors.reportsSettled");
    }
    // One already down with the chat it was branched off gets a takedown of
    // its own here, which the other's restore leaves alone.
    const taken = await tx
      .update(chatShare)
      .set({ takenDownAt: sql`now()` })
      .where(
        and(
          withBranches(input.chatId),
          eq(chatShare.userId, target.id),
          or(isNull(chatShare.takenDownAt), wentDownWith(input.chatId)),
        ),
      )
      .returning({ id: chatShare.id });
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "share.take_down",
      target,
      details: {
        chatId: input.chatId,
        shareIds: taken.map((row) => row.id),
        wasPublic: share.isPublic,
        reports,
      },
    });
    return taken.length > 1;
  });
  await sendShareRemovedNotice(input.chatId, withOthers).catch(
    (error: unknown) =>
      log.error(
        "[sharing] takedown email failed",
        localOnly(error instanceof Error ? error.message : String(error)),
      ),
  );
  return { removed: true };
}

/**
 * Undo a takedown: every link that went down in it opens again, for whom it
 * did before. They are found by their common time, not by their branches: a
 * chat in between may be deleted by now.
 */
export async function restoreShare(
  admin: AdminContext,
  input: { chatId: string },
): Promise<{ restored: true }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const ownerId = await reportedOwner(input.chatId);
  return db.transaction(async (tx) => {
    const target = await lockTarget(tx, admin, ownerId);
    const [decided] = await tx
      .select({ id: shareReport.id })
      .from(shareReport)
      .innerJoin(chatShare, eq(chatShare.chatId, shareReport.chatId))
      .where(and(eq(shareReport.chatId, input.chatId), IS_IN_FORCE))
      .limit(1);
    const restored = decided
      ? await tx
          .update(chatShare)
          .set({ takenDownAt: null })
          .where(
            and(eq(chatShare.userId, target.id), wentDownWith(input.chatId)),
          )
          .returning({ id: chatShare.id })
      : [];
    if (restored.length === 0) {
      throw new ActionError(404, "admin.errors.linkGone");
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "share.restore",
      target,
      details: {
        chatId: input.chatId,
        shareIds: restored.map((row) => row.id),
      },
    });
    return { restored: true };
  });
}

/**
 * Close the reports the admin was shown and leave the link alone; one that
 * arrived meanwhile stays open. Nothing about the
 * account changes, so another admin's chat is no exception here; a report
 * about one's own live link is for somebody else to judge.
 */
export async function dismissShareReports(
  admin: AdminContext,
  input: { chatId: string; reportIds: readonly string[] },
): Promise<{ dismissed: number }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  const ownerId = await reportedOwner(input.chatId);
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: user.id, email: user.email })
      .from(user)
      .where(eq(user.id, ownerId))
      .for("update");
    if (!target) {
      throw new ActionError(404, "admin.errors.userMissing");
    }
    if (target.id === admin.user.id) {
      const [shared] = await tx
        .select({ id: chatShare.id })
        .from(chatShare)
        .where(eq(chatShare.chatId, input.chatId));
      if (shared) {
        throw new ActionError(400, "admin.errors.ownAccount");
      }
    }
    const dismissed = await settle(
      tx,
      input.chatId,
      "dismissed",
      input.reportIds,
    );
    if (dismissed === 0) {
      throw new ActionError(404, "admin.errors.reportsSettled");
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "share.dismiss_reports",
      target,
      details: { chatId: input.chatId, reports: dismissed },
    });
    return { dismissed };
  });
}
