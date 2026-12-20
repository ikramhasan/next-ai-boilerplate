import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  ilike,
  isNotNull,
  isNull,
  type SQL,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { waitlistEntry } from "@/db/schema/waitlist";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import {
  type AdminWaitlistFilters,
  escapeLike,
  type WaitlistStatus,
} from "./filters";

/*
 * The waitlist, for admins (`/admin/waitlist`). Addresses and dates only:
 * an entry holds nothing else. Changes (invite, remove) are in
 * `mutations.ts`.
 *
 * Each entry is in one state, derived per read:
 * - joined: an account has the address (however it was created);
 * - invited: an admin invited it and no account has it yet;
 * - waiting: neither.
 */

export interface AdminWaitlistRow {
  id: string;
  email: string;
  locale: string;
  /** When the address joined the list (or was invited directly). */
  createdAt: Date;
  invitedAt: Date | null;
  /** The account with this address, once there is one. */
  account: { id: string; createdAt: Date } | null;
}

export interface AdminWaitlistList {
  rows: AdminWaitlistRow[];
  /** Entries in this state matching the search. */
  total: number;
  /** Every state's count under the search. */
  counts: Record<WaitlistStatus, number>;
  page: number;
  pageSize: number;
  pageCount: number;
}

const joined = isNotNull(user.id);

function statusCondition(status: WaitlistStatus): SQL | undefined {
  switch (status) {
    case "joined":
      return joined;
    case "invited":
      return and(isNull(user.id), isNotNull(waitlistEntry.invitedAt));
    default:
      return and(isNull(user.id), isNull(waitlistEntry.invitedAt));
  }
}

/** First come, first served; the latest invitations and accounts first. */
function orderOf(status: WaitlistStatus): SQL[] {
  switch (status) {
    case "joined":
      return [desc(user.createdAt), desc(waitlistEntry.id)];
    case "invited":
      return [desc(waitlistEntry.invitedAt), desc(waitlistEntry.id)];
    default:
      return [asc(waitlistEntry.createdAt), asc(waitlistEntry.id)];
  }
}

export async function listWaitlist(
  admin: AdminContext,
  filters: AdminWaitlistFilters,
): Promise<AdminWaitlistList> {
  assertAdmin(admin);
  const search = filters.q
    ? ilike(waitlistEntry.email, `%${escapeLike(filters.q.toLowerCase())}%`)
    : undefined;
  // Better Auth stores addresses lower-cased, like the waitlist.
  const withAccount = eq(user.email, waitlistEntry.email);

  const [totals] = await db
    .select({
      waiting:
        sql<number>`count(*) filter (where ${statusCondition("waiting")})`.mapWith(
          Number,
        ),
      invited:
        sql<number>`count(*) filter (where ${statusCondition("invited")})`.mapWith(
          Number,
        ),
      joined: sql<number>`count(*) filter (where ${joined})`.mapWith(Number),
    })
    .from(waitlistEntry)
    .leftJoin(user, withAccount)
    .where(search);
  const counts = totals ?? { waiting: 0, invited: 0, joined: 0 };
  const total = counts[filters.status];
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize));
  const page = Math.min(filters.page, pageCount);

  const rows = await db
    .select({
      id: waitlistEntry.id,
      email: waitlistEntry.email,
      locale: waitlistEntry.locale,
      createdAt: waitlistEntry.createdAt,
      invitedAt: waitlistEntry.invitedAt,
      accountId: user.id,
      accountCreatedAt: user.createdAt,
    })
    .from(waitlistEntry)
    .leftJoin(user, withAccount)
    .where(and(statusCondition(filters.status), search))
    .orderBy(...orderOf(filters.status))
    .limit(filters.pageSize)
    .offset((page - 1) * filters.pageSize);

  return {
    rows: rows.map((row) => ({
      id: row.id,
      email: row.email,
      locale: row.locale,
      createdAt: row.createdAt,
      invitedAt: row.invitedAt,
      account:
        row.accountId && row.accountCreatedAt
          ? { id: row.accountId, createdAt: row.accountCreatedAt }
          : null,
    })),
    total,
    counts,
    page,
    pageSize: filters.pageSize,
    pageCount,
  };
}
