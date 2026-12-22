import "server-only";
import { and, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { billingSubscription } from "@/db/schema/billing";
import {
  type ReferralFlag,
  type ReferralRow,
  referral,
} from "@/db/schema/referral";
import { readAppSettings } from "@/lib/admin/enforcement";
import { referralsUrl } from "@/lib/auth/links";
import { emailLocale } from "@/lib/auth/notices";
import { getBackend } from "@/lib/billing/backend";
import { billingSource } from "@/lib/billing/config";
import type { CreemPayment } from "@/lib/billing/creem-schemas";
import { syncSubscription } from "@/lib/billing/sync";
import { queueEmail } from "@/lib/email/send";
import { referralRewardTemplate } from "@/lib/email/templates";
import { log } from "@/lib/log";
import {
  grantReferral,
  isPaymentBehind,
  type LockedReferral,
  lockReferral,
  type ReferralVoidReason,
  voidReferral,
} from "./rewards";

/*
 * What happens to a referral after the first payment (AGENTS.md
 * "Referrals"): the inviter is paid once the hold is over, by the scheduler
 * or an admin, and a payment returned later undoes it. Kept apart from
 * `rewards.ts`, which `billing/sync.ts` calls: this asks the provider.
 *
 * The payment that earned the reward is asked for by its id. The
 * subscription shows only its latest payment, so after a renewal it says
 * nothing about the first.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const BATCH = 50;
/** After the provider could not be asked. */
const RETRY_MS = 60 * 60 * 1000;

type PaymentState = "good" | "returned" | "unknown";

const isWaiting = (row: ReferralRow) =>
  row.status === "held" || row.status === "review";

/** Any other status (a dispute's, or one we have never seen) is not sure. */
const GOOD_STATUSES: readonly string[] = ["paid", "partially_refunded"];

function isReturned(payment: CreemPayment): boolean {
  return (
    payment.status === "refunded" ||
    (payment.refundedCents > 0 &&
      payment.refundedCents >= payment.amountPaidCents)
  );
}

/**
 * Whether the payment behind a waiting referral still stands, asked of the
 * provider now. Bringing the subscription up to date comes first: it may
 * void the referral, or move it to the payment of a new term. Throws when
 * the provider cannot be asked: nobody is paid on a guess.
 */
async function askAboutPayment(id: string): Promise<PaymentState> {
  const [row] = await db
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(referral)
    .innerJoin(
      billingSubscription,
      eq(billingSubscription.id, referral.subscriptionId),
    )
    .where(eq(referral.id, id));
  if (!row) {
    // The invited person's account is gone, and its subscription with it.
    return "good";
  }
  const synced = await syncSubscription(row.subscriptionId);
  if (synced.outcome === "missing") {
    return "unknown";
  }
  const [now] = await db
    .select({
      paymentId: referral.paymentId,
      paidInterval: referral.paidInterval,
      paidPeriodStart: referral.paidPeriodStart,
      paidPeriodEnd: referral.paidPeriodEnd,
      interval: billingSubscription.interval,
      currentPeriodStart: billingSubscription.currentPeriodStart,
    })
    .from(referral)
    .innerJoin(
      billingSubscription,
      eq(billingSubscription.id, referral.subscriptionId),
    )
    .where(eq(referral.id, id));
  if (!now?.paymentId || isPaymentBehind(now, now)) {
    return "unknown";
  }
  const payment = await getBackend().getPayment(now.paymentId);
  if (payment && isReturned(payment)) {
    return "returned";
  }
  return payment && GOOD_STATUSES.includes(payment.status) ? "good" : "unknown";
}

function isSuspended({ invitee, referrer }: LockedReferral): boolean {
  return invitee === "suspended" || referrer === "suspended";
}

/**
 * Why an admin has to look before this inviter is paid: what was seen when
 * the invited person subscribed, and the cap. The inviter's row is locked,
 * so two rewards at once cannot both be the last one under it.
 */
async function reasonsToAsk(
  tx: Transaction,
  locked: LockedReferral,
  payment: PaymentState,
  monthlyCap: number,
): Promise<ReferralFlag[]> {
  const { row } = locked;
  const paidLately = await tx.$count(
    referral,
    and(
      eq(referral.referrerId, row.referrerId ?? ""),
      eq(referral.status, "rewarded"),
      gt(referral.rewardedAt, sql`now() - interval '30 days'`),
    ),
  );
  const flags = new Set(row.flags);
  if (paidLately >= monthlyCap) {
    flags.add("cap");
  }
  if (payment === "unknown") {
    flags.add("payment-unknown");
  }
  if (isSuspended(locked)) {
    // It may be lifted: an admin decides, not the timing.
    flags.add("suspended");
  }
  return [...flags];
}

export type ReferralOutcome =
  | "rewarded"
  | "review"
  | "gone"
  /** Not paid, and why; a suspended account's waits for an admin. */
  | "suspended"
  | ReferralVoidReason;

type Approval = (tx: Transaction) => Promise<void>;

/** Why this referral can never be paid; null when it still can. */
function lostBy(
  locked: LockedReferral,
  payment: PaymentState,
): ReferralVoidReason | null {
  if (payment === "returned") {
    return "refunded";
  }
  return locked.invitee === "deleted" || locked.referrer === "deleted"
    ? "deleted"
    : null;
}

/** Give the inviter their credits, and close the referral. */
async function pay(tx: Transaction, row: ReferralRow) {
  if (row.referrerId) {
    const { referrerId, referrerRewardMicros } = row;
    await grantReferral(tx, referrerId, row.id, referrerRewardMicros);
  }
  await tx
    .update(referral)
    .set({ status: "rewarded", rewardedAt: sql`now()`, dueAt: null })
    .where(eq(referral.id, row.id));
}

/**
 * Settle one referral that waits: pay the inviter, void it, or leave it for
 * an admin. `approval`: an admin decided, so neither the flags nor the cap
 * stop it (a returned payment and a lost account do); it is recorded in the
 * same transaction as the credits, or not at all.
 */
async function settleOne(
  id: string,
  approval?: Approval,
): Promise<ReferralOutcome> {
  const payment = await askAboutPayment(id);
  const { referralTerms } = await readAppSettings();
  let paid: ReferralRow | null = null;
  const outcome = await db.transaction(async (tx): Promise<ReferralOutcome> => {
    const locked = await lockReferral(tx, { id });
    if (!(locked && isWaiting(locked.row))) {
      // Asking about the payment may have just voided it: say why.
      return (locked?.row.voidReason as ReferralVoidReason | null) ?? "gone";
    }
    const { row } = locked;
    const lost = lostBy(locked, payment);
    if (lost) {
      await voidReferral(tx, row, lost);
      return lost;
    }
    if (approval && isSuspended(locked)) {
      return "suspended";
    }
    const flags = approval
      ? []
      : await reasonsToAsk(tx, locked, payment, referralTerms.monthlyCap);
    if (flags.length > 0) {
      await tx
        .update(referral)
        .set({ status: "review", dueAt: null, flags })
        .where(eq(referral.id, id));
      return "review";
    }
    await pay(tx, row);
    await approval?.(tx);
    paid = row;
    return "rewarded";
  });
  if (paid) {
    await tellInviter(paid);
  }
  return outcome;
}

async function tellInviter(row: ReferralRow) {
  const { referrerId, inviteeId, referrerRewardMicros: micros } = row;
  if (!(referrerId && inviteeId) || micros <= 0) {
    return;
  }
  const people = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      locale: user.locale,
    })
    .from(user)
    .where(inArray(user.id, [referrerId, inviteeId]));
  const inviter = people.find((person) => person.id === referrerId);
  const invitee = people.find((person) => person.id === inviteeId);
  if (inviter && invitee) {
    queueEmail(
      inviter.email,
      referralRewardTemplate({
        locale: emailLocale(inviter),
        name: inviter.name,
        inviteeName: invitee.name,
        creditMicros: micros,
        url: referralsUrl(),
      }),
    );
  }
}

/**
 * The scheduler's pass: every hold that is over, oldest first. A failure
 * puts that one off and ends the pass: the provider is most likely down,
 * and asking it for each of the others would hold up billing's other work.
 */
export async function settleDueReferrals(): Promise<number> {
  const due = await db
    .select({ id: referral.id })
    .from(referral)
    .where(and(eq(referral.status, "held"), lte(referral.dueAt, sql`now()`)))
    .orderBy(referral.dueAt)
    .limit(BATCH);
  let settled = 0;
  for (const { id } of due) {
    try {
      await settleOne(id);
      settled += 1;
    } catch (error) {
      log.error(
        "[referrals] a reward could not be settled; trying later",
        error,
      );
      await db
        .update(referral)
        .set({ dueAt: new Date(Date.now() + RETRY_MS) })
        .where(and(eq(referral.id, id), eq(referral.status, "held")));
      break;
    }
  }
  return settled;
}

/** An admin said yes (`src/lib/admin/referrals.ts`): pay it now. */
export function payApprovedReferral(
  id: string,
  approval: Approval,
): Promise<ReferralOutcome> {
  return settleOne(id, approval);
}

/** The referral a subscription at the provider earned, if it still counts. */
async function earnedBy(subscriptionId: string) {
  const [row] = await db
    .select({
      id: referral.id,
      paymentId: referral.paymentId,
      paidPeriodStart: referral.paidPeriodStart,
      paidInterval: referral.paidInterval,
      paidPeriodEnd: referral.paidPeriodEnd,
      interval: billingSubscription.interval,
      currentPeriodStart: billingSubscription.currentPeriodStart,
    })
    .from(referral)
    .innerJoin(
      billingSubscription,
      eq(billingSubscription.id, referral.subscriptionId),
    )
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.subscriptionId, subscriptionId),
        inArray(referral.status, ["held", "review", "rewarded"]),
      ),
    );
  return row ?? null;
}

async function undo(id: string, reason: ReferralVoidReason): Promise<void> {
  await db.transaction(async (tx) => {
    const locked = await lockReferral(tx, { id });
    if (locked && locked.row.status !== "void") {
      await voidReferral(tx, locked.row, reason);
    }
  });
}

/**
 * A refund was made on a subscription, whose row was just synced. Only a
 * full refund of the payment that earned the reward undoes it, at any time.
 * The provider's own record is what counts; right after the refund it may
 * not show yet, so the event is tried again.
 */
export async function referralPaymentReturned(
  subscriptionId: string,
  transactionId: string | null,
): Promise<void> {
  const row = await earnedBy(subscriptionId);
  if (!row?.paymentId || row.paymentId !== transactionId) {
    return;
  }
  if (isPaymentBehind(row, row)) {
    // A change of term returned it; the new term's payment is on its way.
    throw new Error("The provider does not show the new payment yet.");
  }
  const payment = await getBackend().getPayment(row.paymentId);
  if (!payment || (payment.refundedCents === 0 && !isReturned(payment))) {
    throw new Error("The provider does not show the refund yet.");
  }
  if (isReturned(payment)) {
    await undo(row.id, "refunded");
  }
}

/**
 * A payment was disputed: the customer's bank is taking it back. A dispute
 * that does not name its payment counts while the first period runs.
 */
export async function referralPaymentDisputed(
  subscriptionId: string,
  transactionId: string | null,
): Promise<void> {
  const row = await earnedBy(subscriptionId);
  if (!row) {
    return;
  }
  const first = transactionId
    ? transactionId === row.paymentId
    : row.currentPeriodStart.getTime() === row.paidPeriodStart?.getTime();
  if (first) {
    await undo(row.id, "disputed");
  }
}
