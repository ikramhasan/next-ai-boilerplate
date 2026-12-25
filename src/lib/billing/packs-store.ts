import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { type CreditPackOrderRow, creditPackOrder } from "@/db/schema/billing";
import { creditGrant } from "@/db/schema/credit";
import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import { queueBillingEvent } from "@/lib/analytics/outbox";
import { appOrigin } from "@/lib/auth/route";
import { databaseNow, lockUser } from "./allowance";
import {
  chargeBehindCheckout,
  settlePaidCharge,
  switchOff,
  turnOnFromOrder,
} from "./auto-top-up-state";
import { getBackend } from "./backend";
import { billingEnabled, billingSource } from "./config";
import type { CreemCheckout, CreemPayment } from "./creem-schemas";
import { BillingRefusal, type BillingRefusalCode } from "./errors";
import {
  PACK_CHECK_BATCH_SIZE,
  PACK_CHECK_DELAYS_MS,
  PACK_CHECKOUT_WATCH_MS,
  PACK_CHECKOUTS_WATCHED_PER_USER,
  PACK_REFUND_SWEEP_BATCH,
  PACK_REFUND_SWEEP_MAX,
  PACK_REFUND_WATCH_MS,
  PACK_RETURN_FRESH_MS,
} from "./limits";
import { providerLink } from "./manage";
import {
  CREDIT_PACKS,
  type CreditPack,
  isAutoPackProduct,
  type PackId,
  packOfExternalId,
  packRefundMicros,
} from "./packs";
import { PLAN_CURRENCY } from "./plans";
import { packProductIdFor } from "./products";
import { isPaidStatus } from "./state";
import { findLiveSubscription } from "./sync";

/*
 * Credit packs (AGENTS.md "Billing"): a subscriber buys credits that never
 * expire, once, through a hosted checkout. The only writer of the
 * `credit_pack` and `credit_pack_refund` grants.
 *
 * Same rule as subscriptions: the provider is the truth and a webhook is
 * only a hint. A pack is granted from a checkout just fetched (completed,
 * its order paid, ours) and the payment behind it, and taken back from that
 * payment's refunded amount, whoever asks: the buyer coming back, a
 * webhook, the scheduler watching an open checkout, the daily sweep of paid
 * ones. `syncPackCheckout` gives the same ledger asked any number of times,
 * in any order: one grant per order (a unique index), and refunds append
 * only the difference to what was taken back already.
 *
 * "Subscribers only" is decided when the checkout is made. A checkout made
 * then and paid after the plan ended still grants: the buyer paid for it.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Why a user with this live subscription (or none) may not buy a pack;
 * null when they may. The one rule: the checkout, the billing page, the
 * meter's link and the chat's link all ask it.
 */
export function packRefusal(
  subscription: { status: string } | null,
): BillingRefusalCode | null {
  if (!subscription) {
    return "noSubscription";
  }
  if (isPaidStatus(subscription.status)) {
    return null;
  }
  return subscription.status === "paused" ? "planInactive" : "paymentFailed";
}

/** Whether the user may buy a pack now (`packRefusal`). */
export async function canBuyPacks(userId: string): Promise<boolean> {
  if (!billingEnabled()) {
    return false;
  }
  return packRefusal(await findLiveSubscription(userId)) === null;
}

const msFromNow = (ms: number) =>
  sql`now() + make_interval(secs => ${ms / 1000})`;

/**
 * Stop watching the user's oldest open checkouts beyond the newest few.
 * They stay `pending`: a webhook or the buyer's return still grants them.
 */
export async function unwatchOldCheckouts(userId: string): Promise<void> {
  const watched = await db
    .select({ id: creditPackOrder.id })
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, billingSource()),
        eq(creditPackOrder.userId, userId),
        eq(creditPackOrder.status, "pending"),
        isNotNull(creditPackOrder.nextCheckAt),
        // An automatic purchase is money taken already: always watched.
        isNull(creditPackOrder.autoChargeId),
      ),
    )
    .orderBy(desc(creditPackOrder.createdAt))
    .offset(PACK_CHECKOUTS_WATCHED_PER_USER);
  if (watched.length > 0) {
    await db
      .update(creditPackOrder)
      .set({ nextCheckAt: null })
      .where(
        inArray(
          creditPackOrder.id,
          watched.map((row) => row.id),
        ),
      );
  }
}

/**
 * A hosted checkout for a pack, for a subscriber whose plan is paid (the
 * packs top up a plan; they are not a way to use the app without one).
 * The order row is written with it, so the scheduler finds the payment
 * even when its webhook and the buyer never come back.
 */
export async function startPackCheckout(
  user: { id: string; email: string },
  pack: PackId,
): Promise<string> {
  const refusal = packRefusal(await findLiveSubscription(user.id));
  if (refusal) {
    throw new BillingRefusal(refusal);
  }
  const checkout = await getBackend().createCheckout({
    productId: await packProductIdFor(pack),
    userId: user.id,
    customerEmail: user.email,
    // Creem adds `checkout_id`; the page confirms the pack with it.
    successUrl: `${appOrigin()}/settings/billing?purchase=credits`,
  });
  const url = providerLink(checkout.url);
  await db
    .insert(creditPackOrder)
    .values({
      userId: user.id,
      source: billingSource(),
      checkoutId: checkout.id,
      pack,
      creditMicros: CREDIT_PACKS[pack].credits * MICRO_CREDITS_PER_CREDIT,
      nextCheckAt: msFromNow(PACK_CHECK_DELAYS_MS[0] ?? 0),
    })
    .onConflictDoNothing();
  await unwatchOldCheckouts(user.id);
  return url;
}

export type PackSyncResult =
  /** Paid and in the ledger (now or before); refunds applied. */
  | {
      outcome: "granted";
      userId: string;
      creditMicros: number;
      paidAt: Date;
      /** Micro-credits refunds have taken back so far, in total. */
      takenBackMicros: number;
      /** The payment shows a refund (full or partial). */
      paymentRefunded: boolean;
    }
  /** Not paid yet, as far as the provider says. */
  | { outcome: "pending" }
  /** The provider does not know the checkout. */
  | { outcome: "missing" }
  /** Not a pack of ours to grant; `reason` is for the event log. */
  | { outcome: "ignored"; reason: string };

/** Payment statuses a pack is first granted on (a refund is applied after). */
const PAID_PAYMENT_STATUSES = [
  "paid",
  "refunded",
  "partialRefund",
  "partially_refunded",
];

function orderRow(tx: Transaction | typeof db, checkoutId: string) {
  return tx
    .select()
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, billingSource()),
        eq(creditPackOrder.checkoutId, checkoutId),
      ),
    );
}

/** Micro-credits refunds of the order have taken back so far (positive). */
async function takenBack(tx: Transaction, orderId: string): Promise<number> {
  const result = await tx.execute<{ taken: string }>(sql`
    select coalesce(-sum(${creditGrant.amountMicros}), 0) as taken
    from ${creditGrant}
    where ${creditGrant.packOrderId} = ${orderId}
      and ${creditGrant.kind} = 'credit_pack_refund'
  `);
  return Number(result.rows[0]?.taken ?? 0);
}

/** An order's list price; an old row has none: a cent for each credit. */
function listCents(order: CreditPackOrderRow): number {
  return (
    order.priceCents ??
    Math.round(order.creditMicros / MICRO_CREDITS_PER_CREDIT)
  );
}

/**
 * Take back what the payment's refunds call for and has not been taken
 * back yet. The caller holds the user's lock and the order row's. Returns
 * the total taken back.
 */
async function applyRefunds(
  tx: Transaction,
  order: CreditPackOrderRow,
  payment: CreemPayment,
): Promise<number> {
  const due = packRefundMicros({
    creditMicros: order.creditMicros,
    paymentStatus: payment.status,
    amountPaidCents: payment.amountPaidCents,
    refundedCents: payment.refundedCents,
  });
  const taken = await takenBack(tx, order.id);
  if (due > taken) {
    await tx.insert(creditGrant).values({
      userId: order.userId,
      kind: "credit_pack_refund",
      amountMicros: -(due - taken),
      packOrderId: order.id,
    });
    await queueBillingEvent(tx, order.userId, "credit_pack_refunded", {
      product: order.pack,
      // The refunded share of the list price, as the admin figures have it.
      revenue: -Math.round(
        ((due - taken) / order.creditMicros) * listCents(order),
      ),
      currency: PLAN_CURRENCY,
    });
    // The balance just dropped: buying a pack for it would undo the refund.
    await switchOff(tx, order.userId, "refunded");
  }
  return Math.max(due, taken);
}

const showsRefund = (payment: CreemPayment) =>
  payment.status === "refunded" || payment.refundedCents > 0;

/**
 * Whether a paid checkout is a pack of ours: the pack it is for, or why
 * it is not (`ignored`, which is final). Throws when it cannot be told
 * from this answer.
 */
function judgePaidCheckout(
  checkout: CreemCheckout,
  row: CreditPackOrderRow | undefined,
): { pack: CreditPack } | { outcome: "ignored"; reason: string } {
  if (checkout.productExternalId === null) {
    // The product came as a bare id: what was bought cannot be told from
    // this answer. Never "ignored" for that (it would be final).
    throw new Error(
      `Creem sent paid checkout ${checkout.id} without its product; asking again later.`,
    );
  }
  const pack = packOfExternalId(checkout.productExternalId);
  if (!pack) {
    if (row) {
      log.error(
        `[billing] pack checkout ${checkout.id} is for ${checkout.productExternalId}, not a pack`,
      );
    }
    // Without a row: another product's one-time sale (a store can serve
    // more than this app). Not ours, nothing to say.
    return { outcome: "ignored", reason: "not a credit pack's product" };
  }
  if (row && row.pack !== pack.id) {
    log.error(
      `[billing] pack checkout ${checkout.id} is for ${checkout.productExternalId}, our row for ${row.pack}`,
    );
    return { outcome: "ignored", reason: "product is not our row's" };
  }
  if (row && checkout.userId !== null && checkout.userId !== row.userId) {
    log.error(
      `[billing] pack checkout ${checkout.id}: its user is not our row's`,
    );
    return { outcome: "ignored", reason: "user is not our row's" };
  }
  return { pack };
}

/**
 * Write a paid pack into the ledger under the user's lock: the order
 * paid and its grant once, then what refunds call for.
 */
function writePaidPack(input: {
  userId: string;
  checkout: CreemCheckout;
  transactionId: string;
  pack: CreditPack;
  hadRow: boolean;
  /** The automatic purchase this is, when it has no row yet. */
  autoChargeId: string | null;
  payment: CreemPayment;
}): Promise<PackSyncResult> {
  const { userId, checkout, transactionId, pack, payment } = input;
  return db.transaction(async (tx): Promise<PackSyncResult> => {
    if (!(await lockUser(tx, userId))) {
      log.error(
        `[billing] pack checkout ${checkout.id} was paid for an account that no longer exists: refund it at the provider`,
      );
      return { outcome: "ignored", reason: "no such user" };
    }
    if (!input.hadRow) {
      await tx
        .insert(creditPackOrder)
        .values({
          userId,
          source: billingSource(),
          checkoutId: checkout.id,
          pack: pack.id,
          creditMicros: pack.credits * MICRO_CREDITS_PER_CREDIT,
          autoChargeId: input.autoChargeId,
        })
        .onConflictDoNothing();
    }
    const [locked] = await orderRow(tx, checkout.id).for("update");
    if (!locked) {
      throw new Error("The credit pack order was neither found nor written.");
    }
    let order = locked;
    if (order.status !== "paid") {
      // Paid for more than one (the buyer changed the quantity): all of them.
      const creditMicros = order.creditMicros * checkout.units;
      const [updated] = await tx
        .update(creditPackOrder)
        .set({
          status: "paid",
          creditMicros,
          // The list price of what was bought, for the revenue figures.
          priceCents: pack.priceCents * checkout.units,
          orderId: checkout.order?.id ?? null,
          transactionId,
          paidAt: await databaseNow(tx),
          nextCheckAt: null,
        })
        .where(eq(creditPackOrder.id, order.id))
        .returning();
      if (!updated) {
        throw new Error("The credit pack order was not updated.");
      }
      order = updated;
      await tx
        .insert(creditGrant)
        .values({
          userId,
          kind: "credit_pack",
          amountMicros: creditMicros,
          packOrderId: order.id,
        })
        .onConflictDoNothing({
          target: creditGrant.packOrderId,
          where: sql`${creditGrant.kind} = 'credit_pack'`,
        });
      await queueBillingEvent(tx, userId, "credit_pack_purchased", {
        product: order.pack,
        revenue: listCents(order),
        currency: PLAN_CURRENCY,
      });
      await settlePaidCharge(tx, order, payment);
      await turnOnFromOrder(
        tx,
        order,
        checkout.customerId,
        checkout.units,
        payment,
      );
    }
    const takenBackMicros = await applyRefunds(tx, order, payment);
    return {
      outcome: "granted",
      userId,
      creditMicros: order.creditMicros,
      paidAt: order.paidAt ?? new Date(),
      takenBackMicros,
      paymentRefunded: showsRefund(payment),
    };
  });
}

/**
 * Whose a paid checkout is. Our row says so; a checkout we have no row for
 * (the row's write failed after the checkout was made) says so in the
 * metadata our checkout put there. Never an email. The checkout of an
 * automatic purchase is the provider's own and says nothing: until its
 * row is written, the purchase we asked for does.
 */
async function ownerOf(
  checkout: CreemCheckout,
  row: CreditPackOrderRow | undefined,
  pack: CreditPack,
): Promise<{ userId: string | null; autoChargeId: string | null }> {
  if (row) {
    return { userId: row.userId, autoChargeId: row.autoChargeId };
  }
  if (isAutoPackProduct(checkout.productExternalId)) {
    const purchase = await chargeBehindCheckout(db, checkout, pack.id);
    const named = checkout.userId;
    if (purchase && (named === null || named === purchase.userId)) {
      return { userId: purchase.userId, autoChargeId: purchase.id };
    }
    // Our own answer may have written the row, and settled the purchase,
    // since this began.
    const [written] = await orderRow(db, checkout.id);
    if (written) {
      return { userId: written.userId, autoChargeId: written.autoChargeId };
    }
  }
  return { userId: checkout.userId, autoChargeId: null };
}

/**
 * Fetch the checkout (and, once paid, its payment) from the provider and
 * write what they say: grant the pack once, take back what was refunded.
 * Safe to call any number of times, from anywhere. Throws when the
 * provider's answer cannot be judged yet (ask again later).
 */
export async function syncPackCheckout(
  checkoutId: string,
): Promise<PackSyncResult> {
  const checkout = await getBackend().getCheckout(checkoutId);
  if (!checkout) {
    return { outcome: "missing" };
  }
  if (checkout.subscriptionId !== null) {
    return { outcome: "ignored", reason: "a subscription's checkout" };
  }
  const transactionId = checkout.order?.transactionId ?? null;
  const paid =
    checkout.status === "completed" && checkout.order?.status === "paid";
  // Nothing is judged before the payment: a pending checkout's shape
  // decides nothing.
  if (!(paid && transactionId)) {
    return { outcome: "pending" };
  }
  const [row] = await orderRow(db, checkoutId);
  const judged = judgePaidCheckout(checkout, row);
  if ("outcome" in judged) {
    return judged;
  }
  const payment = await getBackend().getPayment(transactionId);
  if (!payment) {
    throw new Error(`The provider does not know payment ${transactionId}.`);
  }
  // Once granted, a refund is applied whatever the payment's status word.
  if (
    row?.status !== "paid" &&
    !PAID_PAYMENT_STATUSES.includes(payment.status)
  ) {
    return { outcome: "pending" };
  }
  const { userId, autoChargeId } = await ownerOf(checkout, row, judged.pack);
  if (!userId) {
    log.error(
      "[billing] pack checkout %s was paid with no user of ours in it: refund it at the provider",
      checkout.id,
    );
    return { outcome: "ignored", reason: "no user" };
  }
  return writePaidPack({
    userId,
    checkout,
    transactionId,
    pack: judged.pack,
    hadRow: row !== undefined,
    autoChargeId,
    payment,
  });
}

/**
 * The buyer is back from the checkout: if it is theirs and paid, the pack
 * is in the ledger when this returns, without waiting for the webhook.
 * The URL they came back with proves nothing: the checkout is fetched.
 * `added` (say so) for a pack just paid; `done` for an old one (a return
 * URL opened again: nothing to say).
 */
export async function confirmPackCheckout(
  userId: string,
  checkoutId: string,
): Promise<
  { state: "added"; credits: number } | { state: "done" } | { state: "pending" }
> {
  const [row] = await orderRow(db, checkoutId);
  if (row?.userId !== userId) {
    return { state: "pending" };
  }
  const result = await syncPackCheckout(checkoutId);
  if (result.outcome !== "granted" || result.userId !== userId) {
    return { state: "pending" };
  }
  const fresh =
    result.takenBackMicros === 0 &&
    (await databaseNow(db)).getTime() - result.paidAt.getTime() <
      PACK_RETURN_FRESH_MS;
  return fresh
    ? {
        state: "added",
        credits: Math.round(result.creditMicros / MICRO_CREDITS_PER_CREDIT),
      }
    : { state: "done" };
}

/**
 * The scheduler's pass over open pack checkouts: ask about each whose
 * time has come, with a growing delay, until it is paid or a day old. An
 * answer that cannot be judged yet (a failure, a checkout without its
 * product) is asked again; only "not ours" or a day without payment ends
 * the watch.
 */
export async function checkDuePackOrders(): Promise<number> {
  const due = await db
    .select()
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, billingSource()),
        eq(creditPackOrder.status, "pending"),
        isNotNull(creditPackOrder.nextCheckAt),
        lte(creditPackOrder.nextCheckAt, sql`now()`),
      ),
    )
    .orderBy(asc(creditPackOrder.nextCheckAt))
    .limit(PACK_CHECK_BATCH_SIZE);
  for (const row of due) {
    let result: PackSyncResult | null = null;
    try {
      result = await syncPackCheckout(row.checkoutId);
    } catch (error) {
      log.warn(
        `[billing] pack checkout ${row.checkoutId} could not be checked`,
        error,
      );
    }
    if (result?.outcome === "granted") {
      continue;
    }
    const delay =
      PACK_CHECK_DELAYS_MS[
        Math.min(row.checks + 1, PACK_CHECK_DELAYS_MS.length - 1)
      ] ?? 0;
    const giveUp =
      result?.outcome === "ignored" ||
      Date.now() - row.createdAt.getTime() >= PACK_CHECKOUT_WATCH_MS;
    await db
      .update(creditPackOrder)
      .set(
        giveUp
          ? { status: "abandoned", nextCheckAt: null, checks: row.checks + 1 }
          : { checks: row.checks + 1, nextCheckAt: msFromNow(delay) },
      )
      .where(
        and(
          eq(creditPackOrder.id, row.id),
          eq(creditPackOrder.status, "pending"),
        ),
      );
  }
  return due.length;
}

/** Read one paid pack's payment again and take back what was refunded. */
async function recheckRefunds(row: CreditPackOrderRow): Promise<boolean> {
  if (!row.transactionId) {
    return false;
  }
  const payment = await getBackend().getPayment(row.transactionId);
  if (!payment) {
    log.error(
      `[billing] the provider no longer knows payment ${row.transactionId} of pack order ${row.id}`,
    );
    return false;
  }
  await db.transaction(async (tx) => {
    if (!(await lockUser(tx, row.userId))) {
      return;
    }
    const [locked] = await orderRow(tx, row.checkoutId).for("update");
    if (locked) {
      await applyRefunds(tx, locked, payment);
    }
  });
  return true;
}

/**
 * The daily pass over paid packs: read each recent payment again, least
 * recently checked first, so a refund whose webhook was lost still takes
 * the credits back. Returns how many were read.
 */
export async function sweepPackRefunds(): Promise<number> {
  let read = 0;
  let seen = 0;
  // Each page moves `refund_checked_at` on, so the next page is the next
  // least recently checked; the day's cap keeps one run bounded.
  while (seen < PACK_REFUND_SWEEP_MAX) {
    const page = await db
      .select()
      .from(creditPackOrder)
      .where(
        and(
          eq(creditPackOrder.source, billingSource()),
          eq(creditPackOrder.status, "paid"),
          gt(
            creditPackOrder.paidAt,
            sql`now() - make_interval(secs => ${PACK_REFUND_WATCH_MS / 1000})`,
          ),
          sql`(${creditPackOrder.refundCheckedAt} is null or ${creditPackOrder.refundCheckedAt} < now() - interval '12 hours')`,
        ),
      )
      .orderBy(
        sql`${creditPackOrder.refundCheckedAt} asc nulls first`,
        asc(creditPackOrder.paidAt),
      )
      .limit(PACK_REFUND_SWEEP_BATCH);
    if (page.length === 0) {
      break;
    }
    for (const row of page) {
      seen += 1;
      try {
        if (await recheckRefunds(row)) {
          read += 1;
        }
      } catch (error) {
        log.warn(
          `[billing] pack order ${row.id}'s payment could not be read`,
          error,
        );
      }
      // Moved on even after a failure: one bad payment never blocks the rest.
      await db
        .update(creditPackOrder)
        .set({ refundCheckedAt: sql`now()` })
        .where(eq(creditPackOrder.id, row.id));
    }
  }
  if (seen >= PACK_REFUND_SWEEP_MAX) {
    log.warn(
      `[billing] the pack refund sweep stopped at ${PACK_REFUND_SWEEP_MAX}; the rest are read tomorrow`,
    );
  }
  return read;
}
