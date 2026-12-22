import "server-only";
import { and, eq, ne, sql } from "drizzle-orm";
import type { db } from "@/db/client";
import { userBan } from "@/db/schema/admin";
import { authEvent } from "@/db/schema/auth";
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
import {
  isPaidStatus,
  type SubscriptionSnapshot,
  sameInstant,
} from "@/lib/billing/state";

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
 * Locks: `lockReferral` says in which order, and why.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ReferralVoidReason =
  "refunded" | "ended" | "disputed" | "deleted" | "rejected";

const DAY_MS = 24 * 60 * 60 * 1000;

type Standing = "good" | "suspended" | "deleted";

/** The user's row locked, and whether the account may be paid. */
async function lockAccount(
  tx: Transaction,
  userId: string | null,
): Promise<Standing> {
  if (!(userId && (await lockUser(tx, userId)))) {
    return "deleted";
  }
  const result = await tx.execute<{ banned: boolean }>(sql`
    select exists (select 1 from ${userBan}
      where ${userBan.userId} = ${userId}
        and (${userBan.expiresAt} is null or ${userBan.expiresAt} > now())
    ) as banned`);
  return result.rows[0]?.banned ? "suspended" : "good";
}

export interface LockedReferral {
  row: ReferralRow;
  invitee: Standing;
  referrer: Standing;
}

/**
 * A referral with both accounts locked, both before the row: deleting an
 * account locks it and then clears its referrals, so the other way round
 * would deadlock with it. The invited person first; the inviter is always
 * the older account, so no two referrals wait for each other.
 */
export async function lockReferral(
  tx: Transaction,
  which: { id: string } | { inviteeId: string },
): Promise<LockedReferral | null> {
  const where =
    "id" in which
      ? eq(referral.id, which.id)
      : eq(referral.inviteeId, which.inviteeId);
  const [seen] = await tx
    .select({
      id: referral.id,
      inviteeId: referral.inviteeId,
      referrerId: referral.referrerId,
    })
    .from(referral)
    .where(where);
  if (!seen) {
    return null;
  }
  const invitee = await lockAccount(tx, seen.inviteeId);
  const referrer = await lockAccount(tx, seen.referrerId);
  const [row] = await tx
    .select()
    .from(referral)
    .where(eq(referral.id, seen.id))
    .for("update");
  return row ? { row, invitee, referrer } : null;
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

/** Losing the inviter is not the invited person's doing: they keep theirs. */
const INVITEE_KEEPS: ReadonlySet<ReferralVoidReason> = new Set(["deleted"]);

/**
 * End a referral: the inviter is not paid any more, and what is left of
 * credits already given goes back. The caller holds `lockReferral`.
 */
export async function voidReferral(
  tx: Transaction,
  row: ReferralRow,
  reason: ReferralVoidReason,
  { inviteeKeeps = INVITEE_KEEPS.has(reason) } = {},
): Promise<void> {
  await tx
    .update(referral)
    .set({ status: "void", voidReason: reason, dueAt: null })
    .where(eq(referral.id, row.id));
  const losing = [inviteeKeeps ? null : row.inviteeId, row.referrerId];
  for (const userId of losing) {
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

const HOUR_MS = 60 * 60 * 1000;

/** The latest payment of a subscription, as the provider shows it. */
type Payment = SubscriptionSnapshot["lastTransaction"];

/** The payment that earned the reward is no longer good, and why. */
function undoneBy(
  row: ReferralRow,
  sub: BillingSubscriptionRow,
  payment: Payment,
  now: Date,
): ReferralVoidReason | null {
  // By its id: another charge in the same period (an upgrade's) may be
  // returned while this one stands.
  if (
    payment?.status === "refunded" &&
    payment.id === row.paymentId &&
    !isPaymentBehind(row, sub)
  ) {
    return "refunded";
  }
  // Cancelling runs to the end of what was paid. Ended before that means
  // the provider, a dispute or a person ended it; not at its end, however
  // long the reward waited.
  const early =
    row.paidPeriodEnd !== null &&
    now.getTime() < row.paidPeriodEnd.getTime() - HOUR_MS;
  return sub.status === "canceled" && row.status !== "rewarded" && early
    ? "ended"
    : null;
}

/** What `referral` keeps of the payment that earned it. */
function paymentOf(sub: BillingSubscriptionRow, paymentId: string) {
  return {
    subscriptionId: sub.id,
    paymentId,
    paidInterval: sub.interval,
    paidPeriodStart: sub.currentPeriodStart,
    paidPeriodEnd: sub.currentPeriodEnd,
  };
}

/**
 * Whether the subscription moved to another term while the referral still
 * stands on the payment of the one before. Monthly to yearly restarts the
 * period: the provider returns the first payment and takes a new one, which
 * it shows seconds after the new period. Until then nothing may be decided
 * from the old payment being returned.
 *
 * Not a renewal (same term), nor a change that waited for the period's end:
 * that is sent in its last hour, when the first payment has been used.
 */
export function isPaymentBehind(
  row: Pick<ReferralRow, "paidInterval" | "paidPeriodStart" | "paidPeriodEnd">,
  sub: Pick<BillingSubscriptionRow, "interval" | "currentPeriodStart">,
): boolean {
  return (
    sub.interval !== row.paidInterval &&
    row.paidPeriodStart !== null &&
    row.paidPeriodEnd !== null &&
    sub.currentPeriodStart > row.paidPeriodStart &&
    sub.currentPeriodStart.getTime() < row.paidPeriodEnd.getTime() - DAY_MS
  );
}

/** Move the referral to the new term's payment, once that is the one shown. */
async function followPayment(
  tx: Transaction,
  row: ReferralRow,
  sub: BillingSubscriptionRow,
  payment: Payment,
): Promise<ReferralRow> {
  // Returned already when first seen: followed all the same, so that it is
  // found returned and nobody keeps credits for it.
  const paymentId =
    payment?.status === "refunded" ? payment.id : goodPayment(payment);
  if (
    !(
      paymentId &&
      isPaymentBehind(row, sub) &&
      sameInstant(payment?.periodStart ?? null, sub.currentPeriodStart)
    )
  ) {
    return row;
  }
  const moved = paymentOf(sub, paymentId);
  await tx.update(referral).set(moved).where(eq(referral.id, row.id));
  return { ...row, ...moved };
}

/** The payment's id if it was paid, and more than nothing; else null. */
function goodPayment(payment: Payment): string | null {
  // Nothing is paid for a plan given for free (a full discount).
  return payment?.status === "paid" && payment.amountPaidCents !== 0
    ? payment.id
    : null;
}

/**
 * Bring the invited person's referral in line with their subscription, just
 * written in this transaction under their lock. `payment`: the latest one
 * the provider shows for it.
 */
export async function settleReferral(
  tx: Transaction,
  sub: BillingSubscriptionRow,
  payment: Payment,
  now: Date,
): Promise<void> {
  const locked = await lockReferral(tx, { inviteeId: sub.userId });
  if (!locked || locked.row.status === "void") {
    return;
  }
  const { row } = locked;
  if (row.status === "joined") {
    await convert(tx, row, sub, goodPayment(payment), now);
    return;
  }
  if (row.subscriptionId !== sub.id) {
    return;
  }
  const current = await followPayment(tx, row, sub, payment);
  const reason = undoneBy(current, sub, payment, now);
  if (reason) {
    await voidReferral(tx, current, reason);
  }
}

/** The first real payment: the invited person is paid, the hold starts. */
async function convert(
  tx: Transaction,
  row: ReferralRow,
  sub: BillingSubscriptionRow,
  paymentId: string | null,
  now: Date,
): Promise<void> {
  const converts =
    paymentId !== null &&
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
      ...paymentOf(sub, paymentId),
      // Whoever pays has signed in, so the address is confirmed.
      confirmedAt: row.confirmedAt ?? now,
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
