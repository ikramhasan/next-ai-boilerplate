import "server-only";
import {
  and,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  max,
  or,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db/client";
import { type AdminEvent, adminEvent } from "@/db/schema/admin";
import { chat } from "@/db/schema/chat";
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
  /**
   * For `chat.view`: the chat, when it still exists and is still the
   * target's (the entry links to it); null otherwise.
   */
  liveChatId: string | null;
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
    liveChatId: null,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * `liveChatId` for the `chat.view` rows whose chat still exists and is the
 * target's. Reads chat ids and owners only, never a title.
 */
export async function withLiveChats(
  rows: AdminEventRow[],
): Promise<AdminEventRow[]> {
  const wanted = new Set<string>();
  for (const row of rows) {
    const chatId = row.details?.chatId;
    if (
      row.action === "chat.view" &&
      typeof chatId === "string" &&
      UUID.test(chatId)
    ) {
      wanted.add(chatId);
    }
  }
  if (wanted.size === 0) {
    return rows;
  }
  const found = await db
    .select({ id: chat.id, userId: chat.userId })
    .from(chat)
    .where(inArray(chat.id, [...wanted]));
  const owners = new Map(found.map((entry) => [entry.id, entry.userId]));
  return rows.map((row) => {
    const chatId = row.details?.chatId;
    return row.action === "chat.view" &&
      typeof chatId === "string" &&
      row.targetUserId !== null &&
      owners.get(chatId) === row.targetUserId
      ? { ...row, liveChatId: chatId }
      : row;
  });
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
    rows: await withLiveChats(rows.map(toAdminEventRow)),
    total: totalCount,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(totalCount / filters.pageSize)),
  };
}

/** Someone who appears as the actor of the audit log: an admin or the CLI. */
export interface AdminEventActor {
  /** The `actor` filter value: the admin's user id, or `cli`. */
  value: string;
  /** Their email at the time of their latest event, or `cli`. */
  label: string;
}

/** @public How many actors the audit filter offers. */
export const ADMIN_EVENT_ACTORS = 100;

/**
 * Everyone who acted in the audit log, most recent first: the choices of
 * its actor filter. (Rows of a deleted admin keep their label but no id,
 * so they cannot be filtered on and are left out.)
 */
export async function listAdminEventActors(
  admin: AdminContext,
): Promise<AdminEventActor[]> {
  assertAdmin(admin);
  const latest = max(adminEvent.createdAt);
  const rows = await db
    .select({
      actorUserId: adminEvent.actorUserId,
      actorLabel: adminEvent.actorLabel,
      latest,
    })
    .from(adminEvent)
    .where(
      or(isNotNull(adminEvent.actorUserId), eq(adminEvent.actorLabel, "cli")),
    )
    .groupBy(adminEvent.actorUserId, adminEvent.actorLabel)
    .orderBy(desc(latest))
    .limit(ADMIN_EVENT_ACTORS * 2);
  // An admin whose email changed appears once, under the latest label.
  const actors = new Map<string, AdminEventActor>();
  for (const row of rows) {
    const value = row.actorUserId ?? "cli";
    if (!actors.has(value)) {
      actors.set(value, { value, label: row.actorLabel });
    }
  }
  return [...actors.values()].slice(0, ADMIN_EVENT_ACTORS);
}
