import { localOnly, log } from "@/lib/log";
import "server-only";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import {
  type BillingEventRow,
  billingEvent,
  creditPackOrder,
} from "@/db/schema/billing";
import {
  referralPaymentDisputed,
  referralPaymentReturned,
} from "@/lib/referrals/due";
import { lockUser } from "./allowance";
import { switchOff } from "./auto-top-up-state";
import { getBackend } from "./backend";
import { billingSource } from "./config";
import type { WebhookEvent } from "./creem-schemas";
import { BillingUpstreamError } from "./errors";
import {
  EVENT_BATCH_SIZE,
  EVENT_MAX_ATTEMPTS,
  EVENT_RETENTION_MS,
  EVENT_RETRY_DELAYS_MS,
} from "./limits";
import { syncPackCheckout } from "./packs-store";
import { isLiveStatus } from "./state";
import {
  findLiveSubscription,
  type SyncResult,
  syncSubscription,
} from "./sync";

/*
 * The webhook inbox (`billing_event`). A delivery is stored first and
 * worked on second: once the row exists Creem gets its 200 and the event
 * is ours to finish, however many attempts that takes. Creem itself gives
 * up after five tries in 24 hours; this does not depend on it.
 *
 * Working on an event means fetching its subscription and writing what
 * the provider says now (`sync.ts`), or, for an event about a credit pack
 * (no subscription, a checkout), fetching its checkout and payment
 * (`packs-store.ts`). The event's type and payload decide nothing, with
 * one exception: a dispute also ends the subscription.
 */

/** How long a claimed event is left alone before someone else may try. */
const CLAIM_MS = 2 * 60 * 1000;

const msFromNow = (ms: number) =>
  sql`now() + make_interval(secs => ${ms / 1000})`;

/**
 * The pack a dispute is about when the event names only its payment: a
 * disputed card must not be charged again, so this one is looked up.
 */
async function disputedCheckout(event: WebhookEvent): Promise<string | null> {
  if (
    event.type !== "dispute.created" ||
    event.subscriptionId !== null ||
    event.transactionId === null
  ) {
    return null;
  }
  const [order] = await db
    .select({ checkoutId: creditPackOrder.checkoutId })
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, billingSource()),
        eq(creditPackOrder.transactionId, event.transactionId),
      ),
    );
  return order?.checkoutId ?? null;
}

/** A bank took a payment back: the card is not charged by itself again. */
async function stopAutoTopUp(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    if (await lockUser(tx, userId)) {
      await switchOff(tx, userId, "disputed", { forgetCard: true });
    }
  });
}

/**
 * Store a verified delivery. Returns the row's id and whether it is new:
 * a redelivery (same event id) finds the row already there. An event
 * about neither a subscription nor a checkout is stored as `ignored`, so
 * it is on record.
 */
export async function receiveEvent(
  event: WebhookEvent,
): Promise<{ id: string; fresh: boolean }> {
  const source = billingSource();
  const checkoutId = event.checkoutId ?? (await disputedCheckout(event));
  const [inserted] = await db
    .insert(billingEvent)
    .values({
      source,
      eventId: event.id,
      type: event.type,
      subscriptionId: event.subscriptionId,
      checkoutId,
      transactionId: event.transactionId,
      ...(event.subscriptionId === null && checkoutId === null
        ? {
            status: "ignored" as const,
            outcome: "not about a subscription or a checkout",
            processedAt: sql`now()`,
          }
        : {}),
    })
    .onConflictDoNothing({
      target: [billingEvent.source, billingEvent.eventId],
    })
    .returning({ id: billingEvent.id });
  if (inserted) {
    return { id: inserted.id, fresh: true };
  }
  const [existing] = await db
    .select({ id: billingEvent.id })
    .from(billingEvent)
    .where(
      and(eq(billingEvent.source, source), eq(billingEvent.eventId, event.id)),
    );
  if (!existing) {
    throw new Error("The billing event was neither inserted nor found.");
  }
  return { id: existing.id, fresh: false };
}

function describe(result: SyncResult): {
  status: "processed" | "ignored";
  outcome: string;
} {
  switch (result.outcome) {
    case "synced":
      return { status: "processed", outcome: "synced" };
    case "duplicate":
      return {
        status: "processed",
        outcome: "second subscription: refunded and ended",
      };
    case "ignored":
      return { status: "ignored", outcome: result.reason };
    case "missing":
      // Either not this store's, or not readable yet: try again.
      throw new Error("The provider does not know the subscription yet.");
  }
}

/**
 * End a disputed subscription. The customer's bank is taking the payment
 * back; charging the card again would only add disputes. Ending it also
 * takes back the month's unused credits (`allowance.ts`).
 */
async function endDisputed(userId: string, subscriptionId: string) {
  const row = await findLiveSubscription(userId);
  if (row?.subscriptionId !== subscriptionId) {
    return;
  }
  log.error(
    `[billing] subscription ${subscriptionId} of user ${userId} was disputed: ending it`,
  );
  try {
    await getBackend().cancel(subscriptionId, "now");
  } catch (error) {
    // Already ended at the provider is the outcome we wanted.
    const refused =
      error instanceof BillingUpstreamError && error.status === 400;
    const snapshot = refused
      ? await getBackend().getSubscription(subscriptionId)
      : null;
    if (!snapshot || isLiveStatus(snapshot.status)) {
      throw error;
    }
  }
  await syncSubscription(subscriptionId);
}

/**
 * An event about a credit pack: sync its checkout. A dispute is logged
 * whatever the outcome (a person decides: the pack's credits may be spent
 * already). A refund the provider does not show yet (its payment is
 * updated a moment after the webhook) is tried again, so the credits are
 * not left spendable until the daily sweep.
 */
async function handlePack(event: BillingEventRow, checkoutId: string) {
  if (event.type === "dispute.created") {
    log.error(`[billing] credit pack checkout ${checkoutId} was disputed`);
    // First: the payment may show the money as returned, and syncing it
    // would switch auto top-up off as a refund.
    const [order] = await db
      .select({ userId: creditPackOrder.userId })
      .from(creditPackOrder)
      .where(
        and(
          eq(creditPackOrder.source, billingSource()),
          eq(creditPackOrder.checkoutId, checkoutId),
        ),
      );
    if (order) {
      await stopAutoTopUp(order.userId);
    }
  }
  const result = await syncPackCheckout(checkoutId);
  switch (result.outcome) {
    case "granted":
      if (event.type === "refund.created" && !result.paymentRefunded) {
        throw new Error("The provider does not show the refund yet.");
      }
      return { status: "processed" as const, outcome: "credit pack synced" };
    case "ignored":
      return { status: "ignored" as const, outcome: result.reason };
    case "pending":
      if (event.type === "checkout.completed") {
        // A completed checkout the provider does not show as paid yet.
        throw new Error("The provider does not show the pack as paid yet.");
      }
      // A refund or dispute of a checkout that never paid: nothing to do.
      return { status: "ignored" as const, outcome: "not paid" };
    case "missing":
      throw new Error("The provider does not know the checkout yet.");
  }
}

async function handle(event: BillingEventRow) {
  if (event.subscriptionId === null) {
    if (event.checkoutId !== null) {
      return handlePack(event, event.checkoutId);
    }
    return {
      status: "ignored" as const,
      outcome: "not about a subscription or a checkout",
    };
  }
  const result = await syncSubscription(event.subscriptionId);
  const described = describe(result);
  if (event.type === "refund.created" && result.outcome === "synced") {
    await referralPaymentReturned(event.subscriptionId, event.transactionId);
  }
  if (event.type === "dispute.created" && result.outcome === "synced") {
    await stopAutoTopUp(result.userId);
    await endDisputed(result.userId, event.subscriptionId);
    // Whether or not there was still something to end: disputes come weeks
    // later, and a retry finds the subscription ended by the first try.
    await referralPaymentDisputed(event.subscriptionId, event.transactionId);
    return { status: "processed" as const, outcome: "disputed: ended" };
  }
  return described;
}

/**
 * Work on one stored event, if nobody else is. A failure leaves it
 * `pending` for a later attempt; after `EVENT_MAX_ATTEMPTS` it is marked
 * `failed` and logged (the daily sweep still corrects the subscription).
 */
export async function processEvent(id: string): Promise<void> {
  const [event] = await db
    .update(billingEvent)
    .set({
      attempts: sql`${billingEvent.attempts} + 1`,
      nextAttemptAt: msFromNow(CLAIM_MS),
    })
    .where(
      and(
        eq(billingEvent.id, id),
        eq(billingEvent.status, "pending"),
        lte(billingEvent.nextAttemptAt, sql`now()`),
      ),
    )
    .returning();
  if (!event) {
    return;
  }
  try {
    const { status, outcome } = await handle(event);
    await db
      .update(billingEvent)
      .set({ status, outcome, processedAt: sql`now()` })
      .where(eq(billingEvent.id, id));
  } catch (error) {
    const message = (
      error instanceof Error ? error.message : String(error)
    ).slice(0, 500);
    const gaveUp = event.attempts >= EVENT_MAX_ATTEMPTS;
    const delay =
      EVENT_RETRY_DELAYS_MS[
        Math.min(event.attempts - 1, EVENT_RETRY_DELAYS_MS.length - 1)
      ] ?? 0;
    await db
      .update(billingEvent)
      .set(
        gaveUp
          ? { status: "failed", outcome: message, processedAt: sql`now()` }
          : { outcome: message, nextAttemptAt: msFromNow(delay) },
      )
      .where(eq(billingEvent.id, id));
    if (gaveUp) {
      log.error(
        `[billing] gave up on event ${event.eventId} (${event.type}) after ${event.attempts} attempts`,
        error,
      );
    } else {
      log.warn(
        `[billing] event ${event.eventId} (${event.type}) failed, attempt ${event.attempts}`,
        localOnly(message),
      );
    }
  }
}

/** The scheduler's pass: stored events whose time has come. */
export async function processDueEvents(): Promise<number> {
  const due = await db
    .select({ id: billingEvent.id })
    .from(billingEvent)
    .where(
      and(
        eq(billingEvent.source, billingSource()),
        eq(billingEvent.status, "pending"),
        lte(billingEvent.nextAttemptAt, sql`now()`),
      ),
    )
    .orderBy(asc(billingEvent.nextAttemptAt))
    .limit(EVENT_BATCH_SIZE);
  for (const { id } of due) {
    await processEvent(id);
  }
  return due.length;
}

/** Delete events settled long ago. Pending ones are never deleted. */
export async function pruneEvents(): Promise<number> {
  const removed = await db
    .delete(billingEvent)
    .where(
      and(
        inArray(billingEvent.status, ["processed", "ignored", "failed"]),
        lte(
          billingEvent.receivedAt,
          sql`now() - make_interval(secs => ${EVENT_RETENTION_MS / 1000})`,
        ),
      ),
    )
    .returning({ id: billingEvent.id });
  return removed.length;
}
