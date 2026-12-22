import "server-only";
import { and, asc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import {
  type BillingAllowanceRow,
  type BillingSubscriptionRow,
  billingAllowance,
  billingSubscription,
} from "@/db/schema/billing";
import { charge } from "@/db/schema/chat";
import { creditGrant } from "@/db/schema/credit";
import { queueBillingEvent } from "@/lib/analytics/outbox";
import { billingSource } from "./config";
import { ALLOWANCE_BATCH_SIZE, RENEWAL_GRACE_MS } from "./limits";
import { monthlyRecurringCents, PLAN_CURRENCY } from "./plans";
import {
  type AllowanceMonth,
  allowanceMonthAt,
  carryMicros,
  expiryMicros,
  firstGrantMicros,
  isPaidStatus,
  planRateMicros,
  sameInstant,
  topUpMicros,
  unusedMicros,
} from "./state";

/*
 * A plan's credits in the ledger (AGENTS.md "Billing").
 *
 * Credits are granted one month at a time (`billing_allowance`) and what
 * is left of a month is taken back when it ends, so nothing rolls over and
 * a yearly subscriber cannot spend a year's credits and ask for a refund.
 * Every change is an appended `credit_grant` row; nothing is updated or
 * deleted, and the balance stays the plain sum it always was.
 *
 * `settleAllowance` is the only writer. It derives everything from the
 * stored subscription and the time, never from which webhook arrived, so
 * running it twice, late, or in any order gives the same ledger. The
 * unique indexes (one row per month, one grant and one expiry per row)
 * make a double grant impossible even if this code were wrong.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The database's clock: every server agrees on it. */
export async function databaseNow(tx: Transaction | typeof db): Promise<Date> {
  const result = await tx.execute<{ now: Date }>(
    sql`select clock_timestamp() as now`,
  );
  const now = result.rows[0]?.now;
  if (!now) {
    throw new Error("The database did not tell the time.");
  }
  return new Date(now);
}

/** Lock the user's row: grants and adjustments of one user never interleave. */
export async function lockUser(
  tx: Transaction,
  userId: string,
): Promise<boolean> {
  const [row] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, userId))
    .for("no key update");
  return row !== undefined;
}

export async function ledgerTotals(
  tx: Transaction,
  userId: string,
): Promise<{ grantedMicros: number; usedMicros: number }> {
  const result = await tx.execute<{ granted: string; used: string }>(sql`
    select
      (select coalesce(sum(${creditGrant.amountMicros}), 0)
        from ${creditGrant} where ${creditGrant.userId} = ${userId}) as granted,
      (select coalesce(sum(${charge.creditMicros}), 0)
        from ${charge} where ${charge.userId} = ${userId}) as used
  `);
  const row = result.rows[0];
  return {
    grantedMicros: Number(row?.granted ?? 0),
    // A settled-down reserve can momentarily leave less than was read
    // before; never below zero.
    usedMicros: Math.max(Number(row?.used ?? 0), 0),
  };
}

/** What is left of the user's open month of plan credits (0 without one). */
export async function openMonthUnused(
  tx: Transaction,
  userId: string,
  usedNowMicros: number,
): Promise<number> {
  const open = await tx
    .select()
    .from(billingAllowance)
    .where(
      and(
        eq(billingAllowance.userId, userId),
        isNull(billingAllowance.settledAt),
      ),
    );
  return open.reduce(
    (sum, row) => sum + unusedMicros({ ...row, usedNowMicros }),
    0,
  );
}

/**
 * When a month's row is over: at its end, with one exception. The last
 * month of a period that is expected to renew stays open for
 * `RENEWAL_GRACE_MS`, so the renewal (which arrives seconds later and
 * closes it in the same transaction that grants the next) never leaves a
 * moment with no credits in between.
 */
function overAt(row: BillingAllowanceRow, sub: BillingSubscriptionRow): Date {
  const awaitingRenewal =
    sub.status === "active" &&
    sameInstant(row.cycleStart, sub.currentPeriodStart) &&
    sameInstant(row.periodEnd, sub.currentPeriodEnd);
  return awaitingRenewal
    ? new Date(row.periodEnd.getTime() + RENEWAL_GRACE_MS)
    : row.periodEnd;
}

/** What one settle pass knows about the subscription it works on. */
interface Pass {
  tx: Transaction;
  sub: BillingSubscriptionRow;
  now: Date;
  /** The payment of the period in force was refunded. */
  cycleRefunded: boolean;
  canceled: boolean;
}

/** A month of the period in force, as opposed to one of an earlier period. */
function inCurrentCycle(row: BillingAllowanceRow, pass: Pass): boolean {
  return sameInstant(row.cycleStart, pass.sub.currentPeriodStart);
}

function isOver(row: BillingAllowanceRow, pass: Pass): boolean {
  return (
    pass.canceled ||
    pass.cycleRefunded ||
    !inCurrentCycle(row, pass) ||
    pass.now >= overAt(row, pass.sub)
  );
}

/** What a month is worth: as frozen, else (an old row) its list price. */
function monthCents(row: BillingAllowanceRow, sub: BillingSubscriptionRow) {
  return (
    row.mrrCents ??
    monthlyRecurringCents({
      plan: row.plan,
      interval: row.interval ?? sub.interval,
    })
  );
}

/**
 * The share of a month's cents that falls after `now`, as the admin revenue
 * figures count a month cut short or upgraded in its course. The events that
 * carry it name no subscription: they correct revenue, and must not look
 * like a payment of that size to the provider's recurring figures.
 */
function centsLeft(cents: number, month: BillingAllowanceRow, now: Date) {
  const start = month.periodStart.getTime();
  const end = month.periodEnd.getTime();
  const left = end - Math.max(now.getTime(), start);
  return Math.round((cents * left) / (end - start));
}

/**
 * Close a month: take back what is left of its credits. Returns what to
 * carry into the next grant (non-zero only when a new period cut this
 * month short).
 */
async function closeMonth(
  row: BillingAllowanceRow,
  pass: Pass,
): Promise<number> {
  const { tx, sub, now } = pass;
  const totals = await ledgerTotals(tx, sub.userId);
  const unused = unusedMicros({
    grantedMicros: row.grantedMicros,
    baseMicros: row.baseMicros,
    usedBeforeMicros: row.usedBeforeMicros,
    usedNowMicros: totals.usedMicros,
  });
  // Never below what the user holds (a refund in the month took some).
  const expired = expiryMicros(
    unused,
    totals.grantedMicros - totals.usedMicros,
  );
  if (expired > 0) {
    await tx.insert(creditGrant).values({
      userId: sub.userId,
      kind: "subscription_expiry",
      amountMicros: -expired,
      allowanceId: row.id,
    });
  }
  await tx
    .update(billingAllowance)
    .set({ settledAt: now, expiredMicros: expired })
    .where(eq(billingAllowance.id, row.id));
  const unserved =
    now < row.periodEnd ? centsLeft(monthCents(row, sub), row, now) : 0;
  if (unserved > 0) {
    await queueBillingEvent(tx, sub.userId, "plan_month_shortened", {
      product: row.plan,
      interval: row.interval ?? sub.interval,
      revenue: -unserved,
      currency: PLAN_CURRENCY,
    });
  }
  // A new period started before this month was over (the provider
  // restarted it and refunded the unused time): what was used ahead of
  // time comes off the next grant.
  const cutShort =
    !(pass.canceled || pass.cycleRefunded || inCurrentCycle(row, pass)) &&
    now < row.periodEnd;
  return cutShort
    ? carryMicros({
        grantedMicros: row.grantedMicros,
        unusedMicros: unused,
        month: { start: row.periodStart, end: row.periodEnd },
        now,
      })
    : 0;
}

/**
 * Whether a month of the period in force already covers `now`, open or
 * closed. Found by range, not by an exact start, so a provider timestamp
 * that moved by a millisecond grants nothing twice.
 */
async function monthAlreadyGranted(pass: Pass): Promise<boolean> {
  const { tx, sub, now } = pass;
  const covering = await tx
    .select({ cycleStart: billingAllowance.cycleStart })
    .from(billingAllowance)
    .where(
      and(
        eq(billingAllowance.subscriptionId, sub.id),
        lte(billingAllowance.periodStart, now),
        sql`${billingAllowance.periodEnd} > ${now}`,
      ),
    );
  return covering.some((row) =>
    sameInstant(row.cycleStart, sub.currentPeriodStart),
  );
}

/**
 * Grant a month its credits: the plan's, less what was carried in. Null
 * when the month has its row already (the unique index said so).
 */
async function grantMonth(
  month: AllowanceMonth,
  carried: number,
  pass: Pass,
): Promise<BillingAllowanceRow | null> {
  const { tx, sub } = pass;
  const totals = await ledgerTotals(tx, sub.userId);
  const rate = planRateMicros(sub.plan);
  const amount = firstGrantMicros(rate, carried);
  const [inserted] = await tx
    .insert(billingAllowance)
    .values({
      userId: sub.userId,
      subscriptionId: sub.id,
      cycleStart: sub.currentPeriodStart,
      periodStart: month.start,
      periodEnd: month.end,
      plan: sub.plan,
      rateMicros: rate,
      interval: sub.interval,
      mrrCents: monthlyRecurringCents(sub),
      grantedMicros: amount,
      baseMicros: totals.grantedMicros - totals.usedMicros,
      usedBeforeMicros: totals.usedMicros,
    })
    .onConflictDoNothing({
      target: [billingAllowance.subscriptionId, billingAllowance.periodStart],
    })
    .returning();
  if (!inserted) {
    return null;
  }
  await tx.insert(creditGrant).values({
    userId: sub.userId,
    kind: "subscription",
    amountMicros: amount,
    allowanceId: inserted.id,
  });
  // Revenue as the admin figures count it: by the month, at the list price
  // frozen on the row (a yearly payment is twelve of these).
  await queueBillingEvent(tx, sub.userId, "plan_month_paid", {
    product: sub.plan,
    interval: sub.interval,
    revenue: inserted.mrrCents ?? 0,
    currency: PLAN_CURRENCY,
    subscription_id: sub.id,
  });
  return inserted;
}

/**
 * Raise an open month to a higher plan: the difference between the plans
 * for the time left. The row remembers the plan, so doing it again adds
 * nothing.
 */
async function topUpMonth(row: BillingAllowanceRow, pass: Pass): Promise<void> {
  const { tx, sub, now } = pass;
  const rate = planRateMicros(sub.plan);
  if (rate <= row.rateMicros) {
    return;
  }
  const add = topUpMicros({
    rateMicros: row.rateMicros,
    newRateMicros: rate,
    month: { start: row.periodStart, end: row.periodEnd },
    now,
  });
  await tx
    .update(billingAllowance)
    .set({
      plan: sub.plan,
      rateMicros: rate,
      mrrCents: monthlyRecurringCents(sub),
      grantedMicros: row.grantedMicros + add,
      // The month's first upgrade: what it was worth until now (revenue).
      ...(row.upgradedAt === null && {
        upgradedAt: now,
        upgradedFromPlan: row.plan,
        upgradedFromMrrCents: row.mrrCents,
      }),
    })
    .where(eq(billingAllowance.id, row.id));
  await queueBillingEvent(tx, sub.userId, "plan_month_upgraded", {
    product: sub.plan,
    interval: sub.interval,
    revenue: centsLeft(
      monthlyRecurringCents(sub) - monthCents(row, sub),
      row,
      // A second upgrade: the row keeps only the first one's time, and the
      // figures count the last plan from there.
      row.upgradedAt ?? now,
    ),
    currency: PLAN_CURRENCY,
  });
  if (add > 0) {
    await tx.insert(creditGrant).values({
      userId: sub.userId,
      kind: "subscription_topup",
      amountMicros: add,
      allowanceId: row.id,
    });
  }
}

/**
 * When the subscription's credits next need attention: the open month's
 * end, or, for a paid period that has not begun by our clock (the
 * provider's runs a little ahead, or a renewal was heard of early), its
 * start. Without the second, such a period would get its credits only at
 * the next sync.
 */
function nextDueAt(current: BillingAllowanceRow | null, pass: Pass) {
  const { sub, now } = pass;
  if (current) {
    return overAt(current, sub);
  }
  const notBegunYet =
    isPaidStatus(sub.status) &&
    !pass.cycleRefunded &&
    now < sub.currentPeriodStart;
  return notBegunYet ? sub.currentPeriodStart : null;
}

/**
 * Bring one subscription's credits up to date at `now`: close the months
 * that are over, then grant (or top up) the month in force if it is paid.
 * The caller holds the user's row lock (`lockUser`) and passes the row as
 * just written.
 */
export async function settleAllowance(
  tx: Transaction,
  sub: BillingSubscriptionRow,
  now: Date,
): Promise<void> {
  const pass: Pass = {
    tx,
    sub,
    now,
    cycleRefunded: sameInstant(sub.refundedPeriodStart, sub.currentPeriodStart),
    canceled: sub.status === "canceled",
  };
  let carry = sub.carryMicros;

  const open = await tx
    .select()
    .from(billingAllowance)
    .where(
      and(
        eq(billingAllowance.subscriptionId, sub.id),
        isNull(billingAllowance.settledAt),
      ),
    )
    .orderBy(asc(billingAllowance.periodStart))
    .for("update");

  let current: BillingAllowanceRow | null = null;
  for (const row of open) {
    if (isOver(row, pass)) {
      carry += await closeMonth(row, pass);
    } else {
      current = row;
    }
  }

  const month =
    isPaidStatus(sub.status) && !pass.cycleRefunded
      ? allowanceMonthAt(
          sub.currentPeriodStart,
          sub.currentPeriodEnd,
          sub.interval,
          now,
        )
      : null;
  if (month && current) {
    await topUpMonth(current, pass);
  } else if (month && !(await monthAlreadyGranted(pass))) {
    current = await grantMonth(month, carry, pass);
    if (current) {
      carry = 0;
    }
  }

  await tx
    .update(billingSubscription)
    .set({ carryMicros: carry, allowanceDueAt: nextDueAt(current, pass) })
    .where(eq(billingSubscription.id, sub.id));
}

/**
 * Settle every subscription of the user whose credits are due, in one
 * transaction under the user's lock. Called by a balance read that sees
 * something due (so a user never waits for the scheduler) and by the
 * scheduler (so months end for users who are not looking).
 */
export async function settleUserAllowances(
  userId: string,
  at?: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    if (!(await lockUser(tx, userId))) {
      return;
    }
    const now = at ?? (await databaseNow(tx));
    const due = await tx
      .select()
      .from(billingSubscription)
      .where(
        and(
          eq(billingSubscription.userId, userId),
          eq(billingSubscription.source, billingSource()),
          isNotNull(billingSubscription.allowanceDueAt),
          lte(billingSubscription.allowanceDueAt, now),
        ),
      );
    for (const sub of due) {
      await settleAllowance(tx, sub, now);
    }
  });
}

/** The scheduler's pass: users with credits due, oldest first. */
export async function settleDueAllowances(): Promise<number> {
  const rows = await db
    .selectDistinct({ userId: billingSubscription.userId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        isNotNull(billingSubscription.allowanceDueAt),
        lte(billingSubscription.allowanceDueAt, sql`now()`),
      ),
    )
    .limit(ALLOWANCE_BATCH_SIZE);
  for (const { userId } of rows) {
    await settleUserAllowances(userId);
  }
  return rows.length;
}
