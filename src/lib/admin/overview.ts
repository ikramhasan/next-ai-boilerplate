import "server-only";
import { sql } from "drizzle-orm";
import type { UsageRange } from "@/components/usage/usage-range";
import { db } from "@/db/client";
import {
  GLOBAL_DAILY_SPEND_CAP_NANO_USD,
  STALE_RUN_MS,
  utcDayStart,
} from "@/lib/ai/limits";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { type AdminUsageByUser, topSpenders } from "./usage";
import {
  DAY_MS,
  type Delta,
  lastDays,
  previousWindow,
  rangeDays,
  type Window,
} from "./windows";

/*
 * The admin home: how many people use the app, how much, and what it
 * costs. Counts and money only. All windows are whole UTC days (see
 * `windows.ts`); "active" means started at least one chat turn.
 */

/** @public How many top spenders the overview lists. */
export const OVERVIEW_TOP_SPENDERS = 10;

export interface OverviewDay {
  /** `YYYY-MM-DD` (UTC). */
  day: string;
  signups: number;
  activeUsers: number;
  costNanoUsd: number;
  totalTokens: number;
}

export interface AdminOverview {
  range: UsageRange;
  users: {
    total: number;
    verified: number;
    unverified: number;
    twoFactor: number;
    /** Active bans now. */
    banned: number;
    /** Granted admins (with or without two-factor). */
    admins: number;
  };
  newUsers: { today: Delta; last7d: Delta; last30d: Delta };
  activeUsers: { today: Delta; last7d: Delta; last30d: Delta };
  chats: { total: number; last30d: number };
  messages: { total: number; last30d: number };
  turns: { total: number; last30d: number; runningNow: number };
  /** Of the turns that ended in the last 7 days, the share that failed. */
  failures7d: { failed: number; ended: number; rate: number | null };
  spend: {
    todayNanoUsd: number;
    globalCapNanoUsd: number;
    last7dNanoUsd: number;
    last30dNanoUsd: number;
  };
  /** One entry per UTC day of `range`, zero-filled, oldest first. */
  series: OverviewDay[];
  /** Biggest spenders over `range`. */
  topSpenders: AdminUsageByUser[];
}

function windowsFor(now: Date) {
  const dayStart = utcDayStart(now);
  const today: Window = {
    from: dayStart,
    to: new Date(dayStart.getTime() + DAY_MS),
  };
  const last7d = lastDays(7, now);
  const last30d = lastDays(30, now);
  return { today, last7d, last30d };
}

type Counts = Record<string, string | null>;

async function newUserCounts(windows: ReturnType<typeof windowsFor>) {
  const parts = Object.entries(windows).flatMap(([name, window]) => {
    const previous = previousWindow(window);
    return [
      sql`count(*) filter (where created_at >= ${window.from} and created_at < ${window.to}) as ${sql.identifier(`${name}_current`)}`,
      sql`count(*) filter (where created_at >= ${previous.from} and created_at < ${previous.to}) as ${sql.identifier(`${name}_previous`)}`,
    ];
  });
  const result = await db.execute<Counts>(sql`
    select ${sql.join(parts, sql`, `)}
    from "user"
    where created_at >= ${previousWindow(windows.last30d).from}`);
  return result.rows[0] ?? {};
}

async function activeUserCounts(windows: ReturnType<typeof windowsFor>) {
  const parts = Object.entries(windows).flatMap(([name, window]) => {
    const previous = previousWindow(window);
    return [
      sql`count(distinct user_id) filter (where started_at >= ${window.from} and started_at < ${window.to}) as ${sql.identifier(`${name}_current`)}`,
      sql`count(distinct user_id) filter (where started_at >= ${previous.from} and started_at < ${previous.to}) as ${sql.identifier(`${name}_previous`)}`,
    ];
  });
  const result = await db.execute<Counts>(sql`
    select ${sql.join(parts, sql`, `)}
    from run
    where started_at >= ${previousWindow(windows.last30d).from}`);
  return result.rows[0] ?? {};
}

function deltas(counts: Counts) {
  const delta = (name: string): Delta => ({
    current: Number(counts[`${name}_current`] ?? 0),
    previous: Number(counts[`${name}_previous`] ?? 0),
  });
  return {
    today: delta("today"),
    last7d: delta("last7d"),
    last30d: delta("last30d"),
  };
}

async function totals(now: Date, windows: ReturnType<typeof windowsFor>) {
  const since30 = windows.last30d.from;
  const since7 = windows.last7d.from;
  const staleBefore = new Date(now.getTime() - STALE_RUN_MS);
  const result = await db.execute<Counts>(sql`
    select
      (select count(*) from "user") as users,
      (select count(*) from "user" where email_verified) as verified,
      (select count(*) from "user" where two_factor_enabled) as two_factor,
      (select count(*) from user_ban
        where expires_at is null or expires_at > now()) as banned,
      (select count(*) from admin) as admins,
      (select count(*) from chat) as chats,
      (select count(*) from chat where created_at >= ${since30}) as chats_30d,
      (select count(*) from message) as messages,
      (select count(*) from message where created_at >= ${since30}) as messages_30d,
      (select count(*) from run) as turns,
      (select count(*) from run where started_at >= ${since30}) as turns_30d,
      (select count(*) from run
        where status = 'running' and started_at > ${staleBefore}) as running,
      (select count(*) from run
        where started_at >= ${since7} and status = 'failed') as failed_7d,
      (select count(*) from run
        where started_at >= ${since7} and status <> 'running') as ended_7d,
      spend.today as spend_today, spend.last7d as spend_7d,
      spend.last30d as spend_30d
    from (
      select
        coalesce(sum(cost_nano_usd) filter (where created_at >= ${windows.today.from}), 0) as today,
        coalesce(sum(cost_nano_usd) filter (where created_at >= ${since7}), 0) as last7d,
        coalesce(sum(cost_nano_usd), 0) as last30d
      from charge where created_at >= ${since30}
    ) spend`);
  return result.rows[0] ?? {};
}

async function dailySeries(range: UsageRange, now: Date) {
  const { from, to, days } = rangeDays(range, now);
  // Bucket by date, format once per day (formatting every row is slow).
  const day = (column: string) =>
    sql.raw(`(${column} at time zone 'UTC')::date`);
  const [signups, active, spend] = await Promise.all([
    db.execute<{ day: string; n: string }>(sql`
      select to_char(d, 'YYYY-MM-DD') as day, n from (
        select ${day("created_at")} as d, count(*) as n
        from "user" where created_at >= ${from} and created_at < ${to}
        group by 1) x`),
    db.execute<{ day: string; n: string }>(sql`
      select to_char(d, 'YYYY-MM-DD') as day, count(*) as n from (
        select distinct ${day("started_at")} as d, user_id
        from run where started_at >= ${from} and started_at < ${to}) x
      group by d`),
    // Spend is everything billed (model calls and tool requests, the
    // `charge` view); tokens are the model calls'.
    db.execute<{ day: string; cost: string; tokens: string }>(sql`
      select to_char(d, 'YYYY-MM-DD') as day, sum(cost) as cost,
        sum(tokens) as tokens
      from (
        select ${day("created_at")} as d,
          coalesce(sum(cost_nano_usd), 0) as cost, 0 as tokens
        from charge where created_at >= ${from} and created_at < ${to}
        group by 1
        union all
        select ${day("created_at")} as d, 0 as cost,
          coalesce(sum(total_tokens), 0) as tokens
        from model_call where created_at >= ${from} and created_at < ${to}
        group by 1) x
      group by d`),
  ]);
  const byDay = <T extends { day: string }>(rows: T[]) =>
    new Map(rows.map((row) => [row.day, row]));
  const signupsByDay = byDay(signups.rows);
  const activeByDay = byDay(active.rows);
  const spendByDay = byDay(spend.rows);
  return days.map(
    (entry): OverviewDay => ({
      day: entry,
      signups: Number(signupsByDay.get(entry)?.n ?? 0),
      activeUsers: Number(activeByDay.get(entry)?.n ?? 0),
      costNanoUsd: Number(spendByDay.get(entry)?.cost ?? 0),
      totalTokens: Number(spendByDay.get(entry)?.tokens ?? 0),
    }),
  );
}

export async function getAdminOverview(
  admin: AdminContext,
  range: UsageRange,
  now = new Date(),
): Promise<AdminOverview> {
  assertAdmin(admin);
  const windows = windowsFor(now);
  const [newUsers, activeUsers, counts, series, top] = await Promise.all([
    newUserCounts(windows),
    activeUserCounts(windows),
    totals(now, windows),
    dailySeries(range, now),
    topSpenders(rangeDays(range, now), OVERVIEW_TOP_SPENDERS),
  ]);
  const number = (key: string) => Number(counts[key] ?? 0);
  const failed = number("failed_7d");
  const ended = number("ended_7d");
  return {
    range,
    users: {
      total: number("users"),
      verified: number("verified"),
      unverified: number("users") - number("verified"),
      twoFactor: number("two_factor"),
      banned: number("banned"),
      admins: number("admins"),
    },
    newUsers: deltas(newUsers),
    activeUsers: deltas(activeUsers),
    chats: { total: number("chats"), last30d: number("chats_30d") },
    messages: { total: number("messages"), last30d: number("messages_30d") },
    turns: {
      total: number("turns"),
      last30d: number("turns_30d"),
      runningNow: number("running"),
    },
    failures7d: { failed, ended, rate: ended > 0 ? failed / ended : null },
    spend: {
      todayNanoUsd: number("spend_today"),
      globalCapNanoUsd: GLOBAL_DAILY_SPEND_CAP_NANO_USD,
      last7dNanoUsd: number("spend_7d"),
      last30dNanoUsd: number("spend_30d"),
    },
    series,
    topSpenders: top,
  };
}
