import { log } from "@/lib/log";
import "server-only";
import { and, eq, inArray, ne } from "drizzle-orm";
import { db } from "@/db/client";
import {
  type BillingSubscriptionRow,
  billingSubscription,
} from "@/db/schema/billing";
import { queueBillingEvent } from "@/lib/analytics/outbox";
import { settleReferral } from "@/lib/referrals/rewards";
import { databaseNow, lockUser, settleAllowance } from "./allowance";
import { personPlan, subscriptionEvents } from "./analytics";
import { getBackend } from "./backend";
import { markCancellationResumed } from "./cancellations";
import { billingSource } from "./config";
import { type PlanChoice, planOfExternalId, sameChoice } from "./plans";
import {
  isLiveStatus,
  isPeriodRefunded,
  type SubscriptionSnapshot,
} from "./state";
import { LIVE_STATUSES } from "./types";

/*
 * How a subscription gets into our database: always from a snapshot the
 * provider just gave us, never from what a webhook says happened. A
 * webhook, a returning checkout, an action of the user and the daily sweep
 * all end here, so they cannot disagree, and deliveries that arrive twice,
 * late or out of order (Creem sends `subscription.paid` before
 * `checkout.completed`) change nothing.
 */

export type SyncResult =
  /** Written; the user's credits are up to date. */
  | { outcome: "synced"; userId: string }
  /** Not ours to track; `reason` says why (for the event log). */
  | { outcome: "ignored"; reason: string }
  /** The provider does not know the subscription. */
  | { outcome: "missing" }
  /** A second live subscription of a user who has one: ended and refunded. */
  | { outcome: "duplicate"; userId: string };

type ApplyResult =
  | Exclude<SyncResult, { outcome: "missing" } | { outcome: "duplicate" }>
  /** A newer snapshot was written while this one was being fetched. */
  | { outcome: "stale" }
  | { outcome: "duplicate"; userId: string; heldSubscriptionId: string };

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Why a snapshot is not written over the row we hold (or, without a row,
 * not written at all); null when it should be.
 */
function whyNotWritten(
  row: BillingSubscriptionRow | undefined,
  snapshot: SubscriptionSnapshot,
  fetchedAt: Date,
): ApplyResult | null {
  if (row && row.syncedAt > fetchedAt) {
    return { outcome: "stale" };
  }
  if (!(row || isLiveStatus(snapshot.status))) {
    return { outcome: "ignored", reason: `never active (${snapshot.status})` };
  }
  if (row?.status === "canceled" && snapshot.status !== "canceled") {
    // The provider never revives a cancelled subscription; a snapshot
    // that says otherwise is an old one.
    return { outcome: "ignored", reason: "already canceled" };
  }
  return null;
}

/** Another live subscription the user already has, if any. */
async function otherLiveSubscription(
  tx: Transaction,
  userId: string,
  subscriptionId: string,
): Promise<string | null> {
  const [held] = await tx
    .select({ subscriptionId: billingSubscription.subscriptionId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.userId, userId),
        inArray(billingSubscription.status, [...LIVE_STATUSES]),
        ne(billingSubscription.subscriptionId, subscriptionId),
      ),
    )
    .limit(1);
  return held?.subscriptionId ?? null;
}

/**
 * A live subscription to a plan with no user in its metadata was bought
 * without our checkout (the product's own link at the provider): someone
 * is paying and nobody here gets a plan. Whose it is is never guessed from
 * an email, so say it loudly: a person has to refund it.
 */
function reportBoughtOutside(snapshot: SubscriptionSnapshot): void {
  if (!isLiveStatus(snapshot.status)) {
    return;
  }
  if (snapshot.userId === null) {
    log.error(
      `[billing] subscription ${snapshot.id} to a plan was bought outside the app (no user in its metadata): refund it at the provider`,
    );
    return;
  }
  // Paid as the account was being deleted, or another deployment's on the
  // same store: only a person can tell, so it is said and never cancelled.
  log.warn(
    `[billing] subscription ${snapshot.id} is live for an account this database does not have: end it at the provider unless another deployment owns it`,
  );
}

/** The row's columns as the snapshot has them. */
function columnsFrom(
  snapshot: SubscriptionSnapshot,
  choice: PlanChoice,
  row: BillingSubscriptionRow | undefined,
  clock: Date,
) {
  const pending =
    row?.pendingPlan && row.pendingInterval
      ? { plan: row.pendingPlan, interval: row.pendingInterval }
      : null;
  // A waiting change is over once it happened or the subscription ended.
  const keepPending =
    pending !== null &&
    snapshot.status !== "canceled" &&
    !sameChoice(pending, choice);
  return {
    customerId: snapshot.customerId,
    productId: snapshot.productId,
    plan: choice.plan,
    interval: choice.interval,
    status: snapshot.status,
    currentPeriodStart: snapshot.currentPeriodStart,
    currentPeriodEnd: snapshot.currentPeriodEnd,
    canceledAt: snapshot.canceledAt,
    // Kept once seen: a later payment can hide the refunded one in the
    // snapshot, and a new period clears it by itself (`allowance.ts`).
    refundedPeriodStart: isPeriodRefunded(snapshot)
      ? snapshot.currentPeriodStart
      : (row?.refundedPeriodStart ?? null),
    pendingPlan: keepPending ? (pending?.plan ?? null) : null,
    pendingInterval: keepPending ? (pending?.interval ?? null) : null,
    // Always the real clock (it orders fetches), whatever time a test
    // passes in for the ledger.
    syncedAt: clock,
  };
}

/** What this write means for analytics, stored with it. */
async function queueSubscriptionEvents(
  tx: Transaction,
  before: BillingSubscriptionRow | undefined,
  after: BillingSubscriptionRow,
): Promise<void> {
  const plan = personPlan(after);
  for (const { event, properties } of subscriptionEvents(before, after)) {
    await queueBillingEvent(tx, after.userId, event, properties, plan);
  }
}

/** The credits this write means: the plan's month, then the referral's. */
async function settleCredits(
  tx: Transaction,
  written: BillingSubscriptionRow,
  snapshot: SubscriptionSnapshot,
  now: Date,
): Promise<void> {
  await settleAllowance(tx, written, now);
  const payment = snapshot.lastTransaction;
  await settleReferral(tx, written, payment, now);
}

/**
 * Write one snapshot, under the user's lock, and settle their credits in
 * the same transaction. `fetchedAt` is the database time just before the
 * snapshot was asked for: a row written after that came from a newer
 * fetch, and this one must not overwrite it.
 */
export async function applySnapshot(
  snapshot: SubscriptionSnapshot,
  fetchedAt: Date,
  /** Tests move the clock. */
  at?: Date,
): Promise<ApplyResult> {
  const choice = planOfExternalId(snapshot.externalId);
  if (!choice) {
    return { outcome: "ignored", reason: "not a plan's product" };
  }
  const source = billingSource();
  const key = and(
    eq(billingSubscription.source, source),
    eq(billingSubscription.subscriptionId, snapshot.id),
  );
  return db.transaction(async (tx): Promise<ApplyResult> => {
    const [known] = await tx
      .select({ userId: billingSubscription.userId })
      .from(billingSubscription)
      .where(key);
    // Our own row says whose it is; a new subscription says so in the
    // metadata our checkout put there. Never an email.
    const userId = known?.userId ?? snapshot.userId;
    if (!(userId && (await lockUser(tx, userId)))) {
      reportBoughtOutside(snapshot);
      return { outcome: "ignored", reason: "no such user" };
    }
    const [row] = await tx
      .select()
      .from(billingSubscription)
      .where(key)
      .for("update");
    const refusal = whyNotWritten(row, snapshot, fetchedAt);
    if (refusal) {
      return refusal;
    }
    const held = isLiveStatus(snapshot.status)
      ? await otherLiveSubscription(tx, userId, snapshot.id)
      : null;
    if (held) {
      return { outcome: "duplicate", userId, heldSubscriptionId: held };
    }

    const clock = await databaseNow(tx);
    const values = columnsFrom(snapshot, choice, row, clock);
    const [written] = row
      ? await tx
          .update(billingSubscription)
          .set(values)
          .where(eq(billingSubscription.id, row.id))
          .returning()
      : await tx
          .insert(billingSubscription)
          .values({ ...values, userId, source, subscriptionId: snapshot.id })
          .returning();
    if (!written) {
      throw new Error("The subscription row was not written.");
    }
    await queueSubscriptionEvents(tx, row, written);
    await markCancellationResumed(tx, row, written);
    await settleCredits(tx, written, snapshot, at ?? clock);
    return { outcome: "synced", userId };
  });
}

/** A fetch that keeps losing to newer writes gives up after this many. */
const MAX_STALE_RETRIES = 3;

async function fetchAndApply(
  subscriptionId: string,
): Promise<
  { result: ApplyResult; snapshot: SubscriptionSnapshot } | { result: null }
> {
  for (let attempt = 0; ; attempt += 1) {
    const fetchedAt = await databaseNow(db);
    const snapshot = await getBackend().getSubscription(subscriptionId);
    if (!snapshot) {
      return { result: null };
    }
    const result = await applySnapshot(snapshot, fetchedAt);
    if (result.outcome !== "stale" || attempt >= MAX_STALE_RETRIES) {
      return { result, snapshot };
    }
  }
}

/**
 * Fetch the subscription from the provider and write what it says. Safe
 * to call any number of times, from anywhere, for any reason.
 */
export async function syncSubscription(
  subscriptionId: string,
): Promise<SyncResult> {
  const first = await fetchAndApply(subscriptionId);
  if (first.result === null) {
    return { outcome: "missing" };
  }
  if (first.result.outcome === "stale") {
    // Someone else wrote newer state three times over: theirs stands.
    return { outcome: "ignored", reason: "superseded" };
  }
  if (first.result.outcome !== "duplicate") {
    return first.result;
  }

  // The user already has a live subscription, as far as we know. Make
  // sure of it (it may have ended without our hearing), then look again.
  const { userId, heldSubscriptionId } = first.result;
  const held = await fetchAndApply(heldSubscriptionId);
  const again = await fetchAndApply(subscriptionId);
  if (again.result === null) {
    return { outcome: "missing" };
  }
  if (again.result.outcome !== "duplicate") {
    return again.result.outcome === "stale"
      ? { outcome: "ignored", reason: "superseded" }
      : again.result;
  }
  // Two live subscriptions for one user (two checkouts paid side by
  // side): the second gives them nothing, so its payment is returned and
  // it is ended. Refund first: a retry after a failure in between still
  // sees a live duplicate and finishes the job, and skips the refund once
  // the provider shows the payment as refunded.
  const payment = again.snapshot.lastTransaction;
  log.error(
    `[billing] user ${userId} paid for a second subscription (${subscriptionId}) while ${heldSubscriptionId} is ${held.result?.outcome ?? "missing"}: refunding ${payment?.id ?? "nothing (no payment found)"} and ending it`,
  );
  if (payment && payment.status !== "refunded") {
    await getBackend().refund(payment.id);
  }
  await getBackend().cancel(subscriptionId, "now");
  return { outcome: "duplicate", userId };
}

/** The user's live subscription row, if they have one. */
export async function findLiveSubscription(userId: string) {
  const [row] = await db
    .select()
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.userId, userId),
        inArray(billingSubscription.status, [...LIVE_STATUSES]),
      ),
    )
    .limit(1);
  return row ?? null;
}
