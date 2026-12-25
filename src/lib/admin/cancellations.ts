import "server-only";
import { and, count, desc, eq, gte, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import { planCancellation } from "@/db/schema/plan-cancellation";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import type { CancelReason } from "@/lib/billing/cancel-answer";
import { billingSource } from "@/lib/billing/config";
import type { BillingInterval, PlanId } from "@/lib/billing/plans";
import { dayBounds } from "./filters";

/*
 * Why people cancelled, for the revenue page: how often each option was
 * picked over the page's range, and the answers themselves. Like a rating's
 * note, an answer is addressed to the people running the app, so reading it
 * leaves no audit row.
 */

const PAGE_SIZE = 10;

export interface AdminCancellation {
  id: string;
  user: { id: string; name: string; email: string };
  plan: PlanId;
  interval: BillingInterval;
  reasons: CancelReason[];
  comment: string | null;
  createdAt: Date;
  /** They took the cancellation back. */
  resumed: boolean;
}

export interface AdminCancellations {
  /** Options picked at least once, most often first. */
  reasons: { reason: CancelReason; count: number }[];
  rows: AdminCancellation[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export async function getAdminCancellations(
  admin: AdminContext,
  /** Inclusive UTC days, as the revenue page resolved its range. */
  days: { firstDay: string; lastDay: string },
  wantedPage: number,
): Promise<AdminCancellations> {
  assertAdmin(admin);
  const { from, to } = dayBounds(days.firstDay, days.lastDay);
  const where = and(
    eq(billingSubscription.source, billingSource()),
    from ? gte(planCancellation.createdAt, from) : undefined,
    to ? lt(planCancellation.createdAt, to) : undefined,
  );
  const ofThisSource = eq(
    billingSubscription.id,
    planCancellation.subscriptionId,
  );
  const reason = sql<CancelReason>`unnest(${planCancellation.reasons})`;
  const [[totals], reasons] = await Promise.all([
    db
      .select({ total: count() })
      .from(planCancellation)
      .innerJoin(billingSubscription, ofThisSource)
      .where(where),
    db
      .select({ reason, count: count() })
      .from(planCancellation)
      .innerJoin(billingSubscription, ofThisSource)
      .where(where)
      .groupBy(sql`1`)
      .orderBy(sql`2 desc, 1`),
  ]);
  const total = totals?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(wantedPage, pageCount);
  const rows = await db
    .select({
      id: planCancellation.id,
      user: { id: user.id, name: user.name, email: user.email },
      plan: planCancellation.plan,
      interval: planCancellation.interval,
      reasons: planCancellation.reasons,
      comment: planCancellation.comment,
      createdAt: planCancellation.createdAt,
      resumed: sql<boolean>`${isNotNull(planCancellation.resumedAt)}`,
    })
    .from(planCancellation)
    .innerJoin(billingSubscription, ofThisSource)
    .innerJoin(user, eq(user.id, planCancellation.userId))
    .where(where)
    .orderBy(desc(planCancellation.createdAt), desc(planCancellation.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return { reasons, rows, total, page, pageSize: PAGE_SIZE, pageCount };
}
