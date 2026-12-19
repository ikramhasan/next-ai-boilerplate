import "server-only";
import { and, count, desc, eq, gt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { usageRangeWindow } from "@/components/usage/usage-range";
import { db } from "@/db/client";
import { adminEvent, admin as adminTable } from "@/db/schema/admin";
import { authEvent, passkey, session, user } from "@/db/schema/auth";
import { chat, run } from "@/db/schema/chat";
import { type CreditGrantKind, creditGrant } from "@/db/schema/credit";
import {
  getTodaySpend,
  getUsageSummary,
  type TodaySpend,
  type UsageSummary,
} from "@/lib/ai/chat/data";
import type { ChatErrorKind } from "@/lib/ai/chat/types";
import { DAILY_SPEND_CAP_NANO_USD } from "@/lib/ai/limits";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { type CreditBalance, readCreditBalance } from "@/lib/credits/balance";
import type { AdminEventRow } from "./events";
import { toAdminEventRow, withLiveChats } from "./events";
import type { AdminUserDetailOptions } from "./filters";
import { type AdminUserRow, userRowsByIds } from "./users";

/*
 * One account as an admin sees it: profile, status, sessions, limits,
 * usage, recent runs (metadata only), how many chats they have, and the
 * audit trail about it. No conversation content (message text, tool inputs
 * or outputs, attachments, chat titles): that is read only through
 * `chats.ts`, which records every read in the audit log.
 */

/** @public Rows per page of a user's runs and auth events. */
export const ADMIN_DETAIL_PAGE_SIZE = 20;

export interface AdminRunRow {
  id: string;
  startedAt: Date;
  finishedAt: Date | null;
  trigger: string;
  requestedModel: string;
  /** The model that answered the last call (differs after a fallback). */
  servedModel: string | null;
  effort: string;
  status: string;
  /** The user-facing error kind of a failed run; never the provider text. */
  errorKind: ChatErrorKind | null;
  finishReason: string | null;
  totalTokens: number;
  costNanoUsd: number;
  unpricedCalls: number;
  /** Micro-credits the user was charged for it. */
  creditMicros: number;
  durationMs: number | null;
  timeToFirstTokenMs: number | null;
  /** Model calls (agent steps plus the title, re-runs included). */
  modelCalls: number;
  toolCalls: number;
}

export interface AdminAuthEventRow {
  id: string;
  type: string;
  createdAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  detail: Record<string, string | number | boolean | null> | null;
}

/** One signed-in device (never its token). */
export interface AdminSessionRow {
  createdAt: Date;
  /** Last request on it. */
  lastActiveAt: Date;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

/** @public How many live sessions the detail lists (most recent first). */
export const ADMIN_DETAIL_SESSIONS = 20;

/**
 * One row of `credit_grant`: the sign-up grant, an admin's change, or a
 * paid plan's monthly credits (granted, topped up, expired).
 */
export interface AdminCreditGrantRow {
  id: string;
  kind: CreditGrantKind;
  /** Signed micro-credits. */
  amountMicros: number;
  /** The admin's reason; null for the sign-up grant. */
  note: string | null;
  createdAt: Date;
  /** The admin's current email; null for the sign-up grant or a deleted admin. */
  createdByEmail: string | null;
}

/** @public How many grants the detail lists (newest first). */
export const ADMIN_DETAIL_GRANTS = 100;

export interface AdminUserCredits {
  /** As recorded: reading it never issues the sign-up grant. */
  balance: CreditBalance;
  /** False until the account's first balance read since credits exist. */
  signupGrantIssued: boolean;
  /** Newest first (`ADMIN_DETAIL_GRANTS`). */
  grants: AdminCreditGrantRow[];
  grantsTotal: number;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface AdminUserDetail {
  /** The list row's fields; turns, tokens and spend are all-time. */
  user: AdminUserRow;
  adminGrantedAt: Date | null;
  passkeys: number;
  sessions: {
    active: number;
    /** The most recently used session. */
    latest: {
      ipAddress: string | null;
      userAgent: string | null;
      lastActiveAt: Date;
    } | null;
    /** Live sessions, most recently used first (`ADMIN_DETAIL_SESSIONS`). */
    list: AdminSessionRow[];
  };
  /** The cap that applies to them today. */
  effectiveCapNanoUsd: number;
  defaultCapNanoUsd: number;
  usage: UsageSummary;
  today: TodaySpend;
  /** How many chats they have (a count; the list is `chats.ts`). */
  chats: number;
  runs: Paged<AdminRunRow>;
  authEvents: Paged<AdminAuthEventRow>;
  adminEvents: AdminEventRow[];
  credits: AdminUserCredits;
}

function paged<T>(
  rows: T[],
  total: number,
  page: number,
  pageSize: number,
): Paged<T> {
  return {
    rows,
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  };
}

async function recentRuns(
  userId: string,
  page: number,
): Promise<Paged<AdminRunRow>> {
  const pageSize = ADMIN_DETAIL_PAGE_SIZE;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: run.id,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        trigger: run.trigger,
        requestedModel: run.requestedModelId,
        servedModel: sql<string | null>`(
          select mc.served_model_id from model_call mc
          where mc.run_id = "run"."id" and mc.purpose = 'chat'
          order by mc.started_at desc limit 1)`,
        effort: run.effort,
        status: run.status,
        errorKind: sql<ChatErrorKind | null>`${run.error} ->> 'kind'`,
        finishReason: run.finishReason,
        totalTokens: run.totalTokens,
        costNanoUsd: run.costNanoUsd,
        unpricedCalls: run.unpricedCalls,
        creditMicros: run.creditMicros,
        durationMs: run.durationMs,
        timeToFirstTokenMs: run.timeToFirstTokenMs,
        modelCalls: run.modelCalls,
        toolCalls: run.toolCalls,
      })
      .from(run)
      .where(eq(run.userId, userId))
      .orderBy(desc(run.startedAt), desc(run.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(run).where(eq(run.userId, userId)),
  ]);
  return paged(rows, total?.total ?? 0, page, pageSize);
}

async function authEvents(
  userId: string,
  page: number,
): Promise<Paged<AdminAuthEventRow>> {
  const pageSize = ADMIN_DETAIL_PAGE_SIZE;
  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: authEvent.id,
        type: authEvent.type,
        createdAt: authEvent.createdAt,
        ipAddress: authEvent.ipAddress,
        userAgent: authEvent.userAgent,
        detail: authEvent.detail,
      })
      .from(authEvent)
      .where(eq(authEvent.userId, userId))
      .orderBy(desc(authEvent.createdAt), desc(authEvent.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: count() })
      .from(authEvent)
      .where(eq(authEvent.userId, userId)),
  ]);
  return paged(rows, total?.total ?? 0, page, pageSize);
}

/** The admin who made a grant (a second reference to `user`). */
const grantedBy = alias(user, "granted_by");

async function creditFacts(userId: string): Promise<AdminUserCredits> {
  const [balance, grants, [totals]] = await Promise.all([
    readCreditBalance(userId),
    db
      .select({
        id: creditGrant.id,
        kind: creditGrant.kind,
        amountMicros: creditGrant.amountMicros,
        note: creditGrant.note,
        createdAt: creditGrant.createdAt,
        createdByEmail: grantedBy.email,
      })
      .from(creditGrant)
      .leftJoin(grantedBy, eq(grantedBy.id, creditGrant.createdBy))
      .where(eq(creditGrant.userId, userId))
      .orderBy(desc(creditGrant.createdAt), desc(creditGrant.id))
      .limit(ADMIN_DETAIL_GRANTS),
    db
      .select({
        total: count(),
        signup: sql<boolean>`bool_or(${creditGrant.kind} = 'signup')`,
      })
      .from(creditGrant)
      .where(eq(creditGrant.userId, userId)),
  ]);
  return {
    balance,
    signupGrantIssued: totals?.signup === true,
    grants,
    grantsTotal: totals?.total ?? 0,
  };
}

async function sessionFacts(userId: string, now: Date) {
  const live = and(eq(session.userId, userId), gt(session.expiresAt, now));
  const [[active], list] = await Promise.all([
    db.select({ total: count() }).from(session).where(live),
    db
      .select({
        createdAt: session.createdAt,
        lastActiveAt: session.updatedAt,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress,
        userAgent: session.userAgent,
      })
      .from(session)
      .where(live)
      .orderBy(desc(session.updatedAt), desc(session.id))
      .limit(ADMIN_DETAIL_SESSIONS),
  ]);
  const latest = list[0];
  return {
    active: active?.total ?? 0,
    latest: latest
      ? {
          ipAddress: latest.ipAddress,
          userAgent: latest.userAgent,
          lastActiveAt: latest.lastActiveAt,
        }
      : null,
    list,
  };
}

/** The account, or null when there is no such user (a 404). */
export async function getAdminUser(
  admin: AdminContext,
  userId: string,
  options: AdminUserDetailOptions,
  now = new Date(),
): Promise<AdminUserDetail | null> {
  assertAdmin(admin);
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return null;
  }
  const id = userId.toLowerCase();
  const [row] = await userRowsByIds([id], null, now);
  if (!row) {
    return null;
  }
  const [
    [granted],
    [keys],
    sessions,
    usage,
    today,
    runs,
    events,
    trail,
    credits,
    [chats],
  ] = await Promise.all([
    db
      .select({ grantedAt: adminTable.grantedAt })
      .from(adminTable)
      .where(eq(adminTable.userId, id)),
    db.select({ total: count() }).from(passkey).where(eq(passkey.userId, id)),
    sessionFacts(id, now),
    getUsageSummary({ userId: id }, usageRangeWindow(options.range, now)),
    getTodaySpend({ userId: id }, now),
    recentRuns(id, options.runsPage),
    authEvents(id, options.eventsPage),
    db
      .select()
      .from(adminEvent)
      .where(eq(adminEvent.targetUserId, id))
      .orderBy(desc(adminEvent.createdAt))
      .limit(50),
    creditFacts(id),
    db.select({ total: count() }).from(chat).where(eq(chat.userId, id)),
  ]);
  return {
    user: row,
    adminGrantedAt: granted?.grantedAt ?? null,
    passkeys: keys?.total ?? 0,
    sessions,
    effectiveCapNanoUsd: row.customCapNanoUsd ?? DAILY_SPEND_CAP_NANO_USD,
    defaultCapNanoUsd: DAILY_SPEND_CAP_NANO_USD,
    usage,
    today,
    chats: chats?.total ?? 0,
    runs,
    authEvents: events,
    adminEvents: await withLiveChats(trail.map(toAdminEventRow)),
    credits,
  };
}
