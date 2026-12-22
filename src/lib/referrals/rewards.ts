import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import type { db } from "@/db/client";
import { authEvent, user } from "@/db/schema/auth";
import {
  type BillingSubscriptionRow,
  billingSubscription,
} from "@/db/schema/billing";
import { creditGrant } from "@/db/schema/credit";
import {
  type ReferralFlag,
  type ReferralRow,
  referral,
} from "@/db/schema/referral";
import { queueBillingEvent } from "@/lib/analytics/outbox";
import {
  ledgerTotals,
  lockUser,
  openMonthUnused,
} from "@/lib/billing/allowance";
import { isPaidStatus, sameInstant } from "@/lib/billing/state";

/*
 * What a referral pays (AGENTS.md "Referrals"), and the only writer of the
 * `referral` and `referral_refund` credits.
 *
 * Decided like the plan's own credits (`allowance.ts`): from the stored
 * subscription, in the transaction that writes it, never from a webhook's
 * type, so running it twice, late or out of order pays once. The invited
 * person has their credits at once, like their plan's; the inviter's wait
 * for the hold (`due.ts`).
 *
 * Locks: the invited person's row, then the inviter's. An inviter is always
 * the older account, so no two referrals wait for each other.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ReferralVoidReason =
  "refunded" | "ended" | "disputed" | "suspended" | "deleted" | "rejected";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The invited person's referral, locked. */
export async function lockReferral(
  tx: Transaction,
  inviteeId: string,
): Promise<ReferralRow | null> {
  const [row] = await tx
    .select()
    .from(referral)
    .where(eq(referral.inviteeId, inviteeId))
    .for("update");
  return row ?? null;
}

/** Give one side its credits; the unique index refuses a second time. */
export async function grantReferral(
  tx: Transaction,
  userId: string,
  referralId: string,
  amountMicros: number,
): Promise<void> {
  if (amountMicros > 0) {
    await tx
      .insert(creditGrant)
      .values({ userId, kind: "referral", amountMicros, referralId })
      .onConflictDoNothing();
  }
}

/**
 * Take back what one side has left of its referral credits. They are spent
 * after the plan's month, so what is left is never more than the balance
 * without that month, and the balance never goes below zero for it.
 */
async function takeBack(
  tx: Transaction,
  userId: string,
  referralId: string,
): Promise<void> {
  if (!(await lockUser(tx, userId))) {
    return;
  }
  const [granted] = await tx
    .select({ amountMicros: creditGrant.amountMicros })
    .from(creditGrant)
    .where(
      and(
        eq(creditGrant.referralId, referralId),
        eq(creditGrant.userId, userId),
        eq(creditGrant.kind, "referral"),
      ),
    );
  if (!granted) {
    return;
  }
  const { grantedMicros, usedMicros } = await ledgerTotals(tx, userId);
  const others =
    grantedMicros -
    usedMicros -
    (await openMonthUnused(tx, userId, usedMicros));
  const back = Math.min(granted.amountMicros, Math.max(others, 0));
  if (back > 0) {
    await tx
      .insert(creditGrant)
      .values({
        userId,
        kind: "referral_refund",
        amountMicros: -back,
        referralId,
      })
      .onConflictDoNothing();
  }
}

/** End a referral: nobody is paid any more, and what is left goes back. */
export async function voidReferral(
  tx: Transaction,
  row: ReferralRow,
  reason: ReferralVoidReason,
): Promise<void> {
  await tx
    .update(referral)
    .set({ status: "void", voidReason: reason, dueAt: null })
    .where(eq(referral.id, row.id));
  for (const userId of [row.inviteeId, row.referrerId]) {
    if (userId) {
      await takeBack(tx, userId, row.id);
    }
  }
}

/**
 * Signs that both sides are one person. Families and offices share them
 * too, so they only make an admin look: both accounts were used from one
 * network address (an IPv6 household is its /64), or paid as one customer.
 */
async function suspicions(
  tx: Transaction,
  referrerId: string,
  sub: BillingSubscriptionRow,
): Promise<ReferralFlag[]> {
  const network = (address: unknown) => sql`
    case when family(${address}::inet) = 6
      then network(set_masklen(${address}::inet, 64))
      else network(${address}::inet) end`;
  const networksOf = (userId: string) => sql`
    select ${network(authEvent.ipAddress)} from ${authEvent}
    where ${authEvent.userId} = ${userId} and ${authEvent.ipAddress} is not null`;
  const result = await tx.execute<{ network: boolean }>(sql`
    select exists (
      ${networksOf(sub.userId)} intersect ${networksOf(referrerId)}
    ) as network`);
  const [customer] = await tx
    .select({ id: billingSubscription.id })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, sub.source),
        eq(billingSubscription.customerId, sub.customerId),
        ne(billingSubscription.userId, sub.userId),
      ),
    )
    .limit(1);
  return [
    ...(result.rows[0]?.network ? (["same-network"] as const) : []),
    ...(customer ? (["same-customer"] as const) : []),
  ];
}

/** The payment that converted this referral is no longer good, and why. */
function undoneBy(
  row: ReferralRow,
  sub: BillingSubscriptionRow,
): ReferralVoidReason | null {
  if (sameInstant(sub.refundedPeriodStart, row.paidPeriodStart)) {
    return "refunded";
  }
  // Cancelling runs to the period's end; ended within the hold means a
  // person at the provider, a dispute or a deletion ended it.
  return sub.status === "canceled" && row.status !== "rewarded"
    ? "ended"
    : null;
}

/**
 * Bring the invited person's referral in line with their subscription, just
 * written in this transaction under their lock. `paid`: the provider shows
 * its last payment as paid (a trial, or a plan given for free, is not).
 */
export async function settleReferral(
  tx: Transaction,
  sub: BillingSubscriptionRow,
  paid: boolean,
  now: Date,
): Promise<void> {
  const row = await lockReferral(tx, sub.userId);
  if (!row || row.status === "void") {
    return;
  }
  if (row.status !== "joined") {
    const reason = row.subscriptionId === sub.id ? undoneBy(row, sub) : null;
    if (reason) {
      await voidReferral(tx, row, reason);
    }
    return;
  }
  const converts =
    paid &&
    sub.status !== "trialing" &&
    isPaidStatus(sub.status) &&
    !sameInstant(sub.refundedPeriodStart, sub.currentPeriodStart);
  if (!converts) {
    return;
  }
  await tx
    .update(referral)
    .set({
      status: "held",
      subscriptionId: sub.id,
      paidPeriodStart: sub.currentPeriodStart,
      convertedAt: now,
      dueAt: new Date(now.getTime() + row.holdDays * DAY_MS),
      flags: row.referrerId ? await suspicions(tx, row.referrerId, sub) : [],
    })
    .where(eq(referral.id, row.id));
  await grantReferral(tx, sub.userId, row.id, row.inviteeRewardMicros);
  await queueBillingEvent(tx, sub.userId, "referral_converted", {
    product: sub.plan,
    interval: sub.interval,
  });
}

/** Whether the account exists and is not suspended; its row locked. */
export async function lockGoodAccount(
  tx: Transaction,
  userId: string | null,
): Promise<"good" | "suspended" | "deleted"> {
  if (!(userId && (await lockUser(tx, userId)))) {
    return "deleted";
  }
  const result = await tx.execute<{ banned: boolean }>(sql`
    select exists (select 1 from user_ban
      where user_id = ${userId}
        and (expires_at is null or expires_at > now())) as banned
    from ${user} where ${user.id} = ${userId}`);
  return result.rows[0]?.banned ? "suspended" : "good";
}
