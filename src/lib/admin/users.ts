import "server-only";
import { type SQL, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { utcDayStart } from "@/lib/ai/limits";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import {
  type AdminUserFilters,
  type AdminUserSort,
  dayBounds,
  escapeLike,
  type SpendPeriod,
} from "./filters";
import { periodStart } from "./windows";

/*
 * The admin's user list. Accounts and usage numbers only, no conversation
 * content (message text, tool inputs or outputs, attachments, chat titles):
 * that is read only through `chats.ts`, which records every read.
 *
 * Two plans, picked by the filters:
 * - Sorted by a user column (joined, name, email) with no usage filter:
 *   the page is cut from `user` alone, then only its rows get their usage
 *   figures (index lookups per row).
 * - Sorted or filtered by usage (spend, tokens, turns, last active): the
 *   period's usage is aggregated per user once (covering indexes from
 *   migration 0004), joined to the filtered users, sorted, then cut.
 */

export interface AdminUserBan {
  reason: string;
  createdAt: Date;
  /** Null: until lifted. */
  expiresAt: Date | null;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  /** Granted by the CLI (admin power also needs 2FA, see `isAdmin`). */
  admin: boolean;
  /** Active ban, or null. */
  ban: AdminUserBan | null;
  createdAt: Date;
  /** Start of their latest chat turn. */
  lastActiveAt: Date | null;
  /** Their latest successful sign-in (`auth_event`). */
  lastSignInAt: Date | null;
  /** Over the list's period. */
  turns: number;
  tokens: number;
  spendNanoUsd: number;
  spendTodayNanoUsd: number;
  /** Their own daily cap (null: the default). */
  customCapNanoUsd: number | null;
}

export interface AdminUserList {
  rows: AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  period: SpendPeriod;
  /** Start of the period (null: all time). */
  periodFrom: Date | null;
}

const ACTIVE_BAN = sql`(b.user_id is not null and (b.expires_at is null or b.expires_at > now()))`;

/** Conditions on the user row alone (alias `u`, `b` the ban, `l` the limit). */
function userConditions(filters: AdminUserFilters): SQL[] {
  const where: SQL[] = [];
  if (filters.q) {
    const pattern = `%${escapeLike(filters.q)}%`;
    where.push(
      sql`(u.name ilike ${pattern} escape '\\' or u.email ilike ${pattern} escape '\\')`,
    );
  }
  if (filters.status === "banned") {
    where.push(ACTIVE_BAN);
  } else if (filters.status === "active") {
    where.push(sql`(u.email_verified and not ${ACTIVE_BAN})`);
  } else if (filters.status === "unverified") {
    where.push(sql`not u.email_verified`);
  }
  if (filters.role === "admin") {
    where.push(sql`exists (select 1 from admin a where a.user_id = u.id)`);
  } else if (filters.role === "user") {
    where.push(sql`not exists (select 1 from admin a where a.user_id = u.id)`);
  }
  if (filters.twoFactor === "on") {
    where.push(sql`coalesce(u.two_factor_enabled, false)`);
  } else if (filters.twoFactor === "off") {
    where.push(sql`not coalesce(u.two_factor_enabled, false)`);
  }
  const joined = dayBounds(filters.joinedFrom, filters.joinedTo);
  if (joined.from) {
    where.push(sql`u.created_at >= ${joined.from}`);
  }
  if (joined.to) {
    where.push(sql`u.created_at < ${joined.to}`);
  }
  if (filters.customLimit) {
    where.push(sql`l.daily_spend_cap_nano_usd is not null`);
  }
  if (filters.neverActive) {
    where.push(sql`not exists (select 1 from run r where r.user_id = u.id)`);
  }
  const active = dayBounds(filters.activeFrom, filters.activeTo);
  if (active.from) {
    where.push(
      sql`exists (select 1 from run r where r.user_id = u.id and r.started_at >= ${active.from})`,
    );
  }
  if (active.to) {
    where.push(
      sql`exists (select 1 from run r where r.user_id = u.id and r.started_at < ${active.to})`,
      sql`not exists (select 1 from run r where r.user_id = u.id and r.started_at >= ${active.to})`,
    );
  }
  return where;
}

function whereOf(conditions: SQL[]): SQL {
  return conditions.length > 0
    ? sql`where ${sql.join(conditions, sql` and `)}`
    : sql``;
}

const USER_SORTS: Partial<Record<AdminUserSort, SQL>> = {
  joined: sql`u.created_at`,
  name: sql`lower(u.name)`,
  email: sql`u.email`,
};

const STAT_SORTS: Record<AdminUserSort, SQL> = {
  joined: sql`u.created_at`,
  name: sql`lower(u.name)`,
  email: sql`u.email`,
  spend: sql`coalesce(s.spend, 0)`,
  tokens: sql`coalesce(s.tokens, 0)`,
  turns: sql`coalesce(t.turns, 0)`,
  lastActive: sql`la.last_active`,
};

function direction(filters: AdminUserFilters): SQL {
  return filters.dir === "asc" ? sql`asc nulls first` : sql`desc nulls last`;
}

function needsStats(filters: AdminUserFilters): boolean {
  return (
    USER_SORTS[filters.sort] === undefined ||
    filters.spendMin !== undefined ||
    filters.spendMax !== undefined
  );
}

/**
 * Usage aggregated per user over the period (or all time), only what the
 * sort and the filters need: `s` spend and tokens, `t` turns, `la` the
 * latest turn. Each is one index-only scan (migration 0004).
 */
function statsCtes(filters: AdminUserFilters, from: Date | null): SQL {
  const calls = from ? sql`where created_at >= ${from}` : sql``;
  const runs = from ? sql`where started_at >= ${from}` : sql``;
  const spend =
    filters.sort === "spend" ||
    filters.sort === "tokens" ||
    filters.spendMin !== undefined ||
    filters.spendMax !== undefined;
  const ctes: SQL[] = [
    spend
      ? sql`s as (
          select user_id, sum(spend) as spend, sum(tokens) as tokens from (
            select user_id, sum(cost_nano_usd) as spend, 0 as tokens
            from charge ${calls} group by user_id
            union all
            select user_id, 0 as spend, sum(total_tokens) as tokens
            from model_call ${calls} group by user_id) x
          group by user_id)`
      : sql`s as (select null::uuid as user_id, null::numeric as spend, null::numeric as tokens where false)`,
    filters.sort === "turns"
      ? sql`t as (select user_id, count(*) as turns from run ${runs} group by user_id)`
      : sql`t as (select null::uuid as user_id, null::bigint as turns where false)`,
    filters.sort === "lastActive"
      ? sql`la as (select user_id, max(started_at) as last_active from run group by user_id)`
      : sql`la as (select null::uuid as user_id, null::timestamptz as last_active where false)`,
  ];
  return sql.join(ctes, sql`, `);
}

type IdRow = { id: string; total: string };

async function pageIdsBySql(
  filters: AdminUserFilters,
  from: Date | null,
): Promise<{ ids: string[]; total: number }> {
  const offset = (filters.page - 1) * filters.pageSize;
  const conditions = userConditions(filters);
  if (!needsStats(filters)) {
    const order = USER_SORTS[filters.sort] ?? sql`u.created_at`;
    const [ids, count] = await Promise.all([
      db.execute<IdRow>(sql`
        select u.id, 0 as total
        from "user" u
        left join user_ban b on b.user_id = u.id
        left join user_limit l on l.user_id = u.id
        ${whereOf(conditions)}
        order by ${order} ${direction(filters)}, u.id
        limit ${filters.pageSize} offset ${offset}`),
      db.execute<{ total: string }>(sql`
        select count(*) as total
        from "user" u
        left join user_ban b on b.user_id = u.id
        left join user_limit l on l.user_id = u.id
        ${whereOf(conditions)}`),
    ]);
    return {
      ids: ids.rows.map((row) => row.id),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }
  if (filters.spendMin !== undefined) {
    conditions.push(sql`coalesce(s.spend, 0) >= ${filters.spendMin}`);
  }
  if (filters.spendMax !== undefined) {
    conditions.push(sql`coalesce(s.spend, 0) <= ${filters.spendMax}`);
  }
  const result = await db.execute<IdRow>(sql`
    with ${statsCtes(filters, from)}
    select u.id, count(*) over () as total
    from "user" u
    left join user_ban b on b.user_id = u.id
    left join user_limit l on l.user_id = u.id
    left join s on s.user_id = u.id
    left join t on t.user_id = u.id
    left join la on la.user_id = u.id
    ${whereOf(conditions)}
    order by ${STAT_SORTS[filters.sort]} ${direction(filters)}, u.id
    limit ${filters.pageSize} offset ${offset}`);
  let total = Number(result.rows[0]?.total ?? 0);
  if (result.rows.length === 0 && offset > 0) {
    // Past the last page: count without cutting.
    const count = await db.execute<{ total: string }>(sql`
      with ${statsCtes(filters, from)}
      select count(*) as total
      from "user" u
      left join user_ban b on b.user_id = u.id
      left join user_limit l on l.user_id = u.id
      left join s on s.user_id = u.id
      ${whereOf(conditions)}`);
    total = Number(count.rows[0]?.total ?? 0);
  }
  return { ids: result.rows.map((row) => row.id), total };
}

type RowData = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  email_verified: boolean;
  two_factor_enabled: boolean | null;
  is_admin: boolean;
  ban_reason: string | null;
  ban_created_at: Date | string | null;
  ban_expires_at: Date | string | null;
  ban_active: boolean;
  created_at: Date | string;
  last_active_at: Date | string | null;
  last_sign_in_at: Date | string | null;
  turns: string;
  tokens: string;
  spend: string;
  spend_today: string;
  custom_cap: string | null;
};

function toDate(value: Date | string): Date;
function toDate(value: Date | string | null): Date | null;
function toDate(value: Date | string | null): Date | null {
  if (value === null) {
    return null;
  }
  return value instanceof Date ? value : new Date(value);
}

/** The figures of the given users (any order; reordered by the caller). */
export async function userRowsByIds(
  ids: string[],
  from: Date | null,
  now = new Date(),
): Promise<AdminUserRow[]> {
  if (ids.length === 0) {
    return [];
  }
  const dayStart = utcDayStart(now);
  const callsFrom = from ? sql`and m.created_at >= ${from}` : sql``;
  const chargesFrom = from ? sql`and c.created_at >= ${from}` : sql``;
  const runsFrom = from ? sql`and r.started_at >= ${from}` : sql``;
  const idList = sql.join(
    ids.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const result = await db.execute<RowData>(sql`
    select
      u.id, u.name, u.email, u.image, u.email_verified, u.two_factor_enabled,
      exists (select 1 from admin a where a.user_id = u.id) as is_admin,
      b.reason as ban_reason, b.created_at as ban_created_at,
      b.expires_at as ban_expires_at, ${ACTIVE_BAN} as ban_active,
      u.created_at,
      (select max(r.started_at) from run r where r.user_id = u.id) as last_active_at,
      (select max(e.created_at) from auth_event e
        where e.user_id = u.id and e.type = 'sign_in') as last_sign_in_at,
      (select count(*) from run r where r.user_id = u.id ${runsFrom}) as turns,
      coalesce(mc.tokens, 0) as tokens,
      coalesce(mc.spend, 0) as spend,
      (select coalesce(sum(c.cost_nano_usd), 0) from charge c
        where c.user_id = u.id and c.created_at >= ${dayStart}) as spend_today,
      l.daily_spend_cap_nano_usd as custom_cap
    from "user" u
    left join user_ban b on b.user_id = u.id
    left join user_limit l on l.user_id = u.id
    left join lateral (
      select
        (select sum(c.cost_nano_usd) from charge c
          where c.user_id = u.id ${chargesFrom}) as spend,
        (select sum(m.total_tokens) from model_call m
          where m.user_id = u.id ${callsFrom}) as tokens
    ) mc on true
    where u.id in (${idList})`);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    image: row.image,
    emailVerified: row.email_verified,
    twoFactorEnabled: row.two_factor_enabled === true,
    admin: row.is_admin,
    ban:
      row.ban_active && row.ban_reason !== null && row.ban_created_at !== null
        ? {
            reason: row.ban_reason,
            createdAt: toDate(row.ban_created_at),
            expiresAt: toDate(row.ban_expires_at),
          }
        : null,
    createdAt: toDate(row.created_at),
    lastActiveAt: toDate(row.last_active_at),
    lastSignInAt: toDate(row.last_sign_in_at),
    turns: Number(row.turns),
    tokens: Number(row.tokens),
    spendNanoUsd: Number(row.spend),
    spendTodayNanoUsd: Number(row.spend_today),
    customCapNanoUsd: row.custom_cap === null ? null : Number(row.custom_cap),
  }));
}

/**
 * One page of users matching `filters` (parse them with
 * `parseAdminUserFilters`), with the total for pagination.
 */
export async function listAdminUsers(
  admin: AdminContext,
  filters: AdminUserFilters,
  now = new Date(),
): Promise<AdminUserList> {
  assertAdmin(admin);
  const from = periodStart(filters.period, now);
  const { ids, total } = await pageIdsBySql(filters, from);
  const rows = await userRowsByIds(ids, from, now);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    rows: ids
      .map((id) => byId.get(id))
      .filter((row): row is AdminUserRow => row !== undefined),
    total,
    page: filters.page,
    pageSize: filters.pageSize,
    pageCount: Math.max(1, Math.ceil(total / filters.pageSize)),
    period: filters.period,
    periodFrom: from,
  };
}
