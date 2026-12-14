import "server-only";
import { and, count, desc, eq, gte, isNull, lt, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { type AdminEvent, adminEvent } from "@/db/schema/admin";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { type AdminEventFilters, dayBounds } from "./filters";

/*
 * Reading the admin audit log. (Rows are written by `audit.ts`, inside the
 * transaction of each change, and by the CLI; nothing updates or deletes
 * them.)
 */

export interface AdminEventRow {
  id: string;
  createdAt: Date;
  /** Null for the CLI or a deleted account. */
  actorUserId: string | null;
  /** The admin's email at the time, or `cli`. */
  actorLabel: string;
  action: string;
  targetUserId: string | null;
  /** Kept when the target account is deleted. */
  targetEmail: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
}

export function toAdminEventRow(row: AdminEvent): AdminEventRow {
  return {
    id: row.id,
    createdAt: row.createdAt,
    actorUserId: row.actorUserId,
    actorLabel: row.actorLabel,
    action: row.action,
    targetUserId: row.targetUserId,
    targetEmail: row.targetEmail,
    details: row.details ?? null,
    ip: row.ip,
    userAgent: row.userAgent,
  };
}

export interface AdminEventList {
  rows: AdminEventRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

/** The audit log, newest first, filtered (`parseAdminEventFilters`). */
export async function listAdminEvents(
  admin: AdminContext,
  filters: AdminEventFilters,
): Promise<AdminEventList> {
  assertAdmin(admin);
  const conditions: SQL[] = [];
  if (filters.action) {
    conditions.push(eq(adminEvent.action, filters.action));
  }
  if (filters.actor === "cli") {
    conditions.push(
      isNull(adminEvent.actorUserId),
      eq(adminEvent.actorLabel, "cli"),
    );
  } else if (filters.actor) {
    conditions.push(eq(adminEvent.actorUserId, filters.actor));
  }
  if (filters.target) {
    conditions.push(eq(adminEvent.targetUserId, filters.target));
  }
  const bounds = dayBounds(filters.from, filters.to);
  if (bounds.from) {
    conditions.push(gte(adminEvent.createdAt, bounds.from));
  }
  if (bounds.to) {
    conditions.push(lt(adminEvent.createdAt, bounds.to));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(adminEvent)
      .where(where)
      .orderBy(desc(adminEvent.createdAt), desc(adminEvent.id))
      .limit(filters.pageSize)
      .offset((filters.page - 1) * filters.pageSize),
    db.select({ total: count() }).from(adminEvent).where(where),
  ]);
  const totalCount = total?.total ?? 0;
  return {
    rows: rows.map(toAdminEventRow),
    total: totalCount,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(totalCount / filters.pageSize)),
  };
}
