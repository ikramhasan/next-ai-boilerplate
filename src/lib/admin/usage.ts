import "server-only";
import { sql } from "drizzle-orm";
import {
  type UsageRange,
  usageRangeWindow,
} from "@/components/usage/usage-range";
import { db } from "@/db/client";
import {
  getTodaySpend,
  getUsageSummary,
  type TodaySpend,
  type UsageSummary,
} from "@/lib/ai/chat/data";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";

/*
 * Usage across every user: the usage page's summary (the same code, scoped
 * to everyone), today's spend against the global breaker, and who spent
 * it. Account names and numbers only.
 */

/** @public How many users the usage breakdown lists. */
export const ADMIN_USAGE_TOP_USERS = 50;

export interface AdminUsageByUser {
  /**
   * Null for deleted accounts: their calls are kept (`user_id` set null)
   * and counted together as one row.
   */
  userId: string | null;
  name: string | null;
  email: string | null;
  costNanoUsd: number;
  totalTokens: number;
  modelCalls: number;
  /** Calls with no known price (their tokens count, their cost does not). */
  unpricedCalls: number;
}

export interface AdminUsage {
  range: UsageRange;
  summary: UsageSummary;
  /** Everyone's spend today against `GLOBAL_DAILY_SPEND_CAP_NANO_USD`. */
  today: TodaySpend;
  /** The biggest spenders in the range, most expensive first. */
  byUser: AdminUsageByUser[];
}

/**
 * Top users by spend in `[from, to)` (every billed call and tool request,
 * like the caps; tokens and calls are the model calls').
 * Calls of deleted accounts make one row with a null user.
 */
export async function topSpenders(
  window: { from: Date; to: Date },
  limit: number,
): Promise<AdminUsageByUser[]> {
  const result = await db.execute<{
    user_id: string | null;
    name: string | null;
    email: string | null;
    cost: string;
    tokens: string;
    calls: string;
    unpriced: string;
  }>(sql`
    select s.user_id, u.name, u.email, s.cost, s.tokens, s.calls, s.unpriced
    from (
      select user_id, sum(cost) as cost, sum(tokens) as tokens,
        sum(calls) as calls, sum(unpriced) as unpriced
      from (
        select user_id,
          coalesce(sum(cost_nano_usd), 0) as cost,
          coalesce(sum(total_tokens), 0) as tokens,
          count(*) as calls,
          count(*) filter (where cost_nano_usd is null) as unpriced
        from model_call
        where created_at >= ${window.from} and created_at < ${window.to}
        group by user_id
        union all
        select user_id, coalesce(sum(cost_nano_usd), 0), 0, 0, 0
        from tool_charge
        where created_at >= ${window.from} and created_at < ${window.to}
        group by user_id
      ) x
      group by user_id
      order by cost desc, tokens desc
      limit ${limit}
    ) s
    left join "user" u on u.id = s.user_id
    order by s.cost desc, s.tokens desc`);
  return result.rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    email: row.email,
    costNanoUsd: Number(row.cost),
    totalTokens: Number(row.tokens),
    modelCalls: Number(row.calls),
    unpricedCalls: Number(row.unpriced),
  }));
}

export async function getAdminUsage(
  admin: AdminContext,
  range: UsageRange,
  now = new Date(),
): Promise<AdminUsage> {
  assertAdmin(admin);
  const window = usageRangeWindow(range, now);
  const [summary, today, byUser] = await Promise.all([
    getUsageSummary({ allUsers: true }, window),
    getTodaySpend({ allUsers: true }, now),
    topSpenders(window, ADMIN_USAGE_TOP_USERS),
  ]);
  return { range, summary, today, byUser };
}
