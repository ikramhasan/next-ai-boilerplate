import "server-only";
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { db } from "@/db/client";
import {
  type AutoTopUpChargeRow,
  autoTopUp,
  autoTopUpCharge,
  type CreditPackOrderRow,
} from "@/db/schema/billing";
import { log } from "@/lib/log";
import { isWorthTelling, type TopUpOffReason } from "./auto-top-up";
import { billingSource } from "./config";
import type { CreemPayment } from "./creem-schemas";
import { CREDIT_PACKS, currentPackId } from "./packs";

/*
 * The writes to a user's auto top-up that belong to someone else's
 * transaction: a paid checkout turns it on, a granted pack settles the
 * charge that bought it, a refund, a dispute or a deleted account turns it
 * off. Apart from `auto-top-up-store.ts` (which charges the card), so the
 * pack store can use them. The caller holds the user's lock.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Database = Transaction | typeof db;

/**
 * Turn it off, and say so by email when the user did not do it. Nothing
 * when it is off already, except that `forgetCard` still drops the card.
 */
export async function switchOff(
  tx: Database,
  userId: string,
  reason: TopUpOffReason,
  { forgetCard = false }: { forgetCard?: boolean } = {},
): Promise<void> {
  const mine = and(
    eq(autoTopUp.source, billingSource()),
    eq(autoTopUp.userId, userId),
  );
  await tx
    .update(autoTopUp)
    .set({
      enabled: false,
      offReason: reason,
      noticeDueAt: isWorthTelling(reason) ? sql`now()` : null,
      switchedAt: sql`now()`,
      ...(forgetCard && { customerId: null, consentId: null }),
    })
    .where(and(mine, eq(autoTopUp.enabled, true)));
  if (forgetCard) {
    await tx
      .update(autoTopUp)
      .set({ customerId: null, consentId: null })
      .where(mine);
  }
}

/**
 * The checkout that saves the card is paid: put in force what the user
 * chose when they started it. Called once per order, when it becomes paid.
 */
export async function turnOnFromOrder(
  tx: Transaction,
  order: CreditPackOrderRow,
  customerId: string | null,
  units: number,
  payment: CreemPayment,
): Promise<void> {
  const {
    userId,
    topUpThresholdMicros: thresholdMicros,
    topUpMonthlyLimitCents: monthlyLimitCents,
  } = order;
  const pack = currentPackId(order.pack);
  if (thresholdMicros === null || monthlyLimitCents === null || !pack) {
    return;
  }
  if (payment.status === "refunded" || payment.refundedCents > 0) {
    return;
  }
  if (!customerId) {
    log.error(
      `[billing] checkout ${order.checkoutId} was paid to turn auto top-up on, but names no customer: it stays off`,
    );
    return;
  }
  const source = billingSource();
  // The provider keeps one card per customer, and this payment replaced
  // it. Whoever charged that customer before (an address that moved from
  // one account to another) must not charge this person's card.
  await tx
    .update(autoTopUp)
    .set({
      enabled: false,
      offReason: sql`case when ${autoTopUp.enabled} then 'card' else ${autoTopUp.offReason} end`,
      noticeDueAt: sql`case when ${autoTopUp.enabled} then now() else ${autoTopUp.noticeDueAt} end`,
      customerId: null,
      consentId: null,
    })
    .where(
      and(
        eq(autoTopUp.source, source),
        eq(autoTopUp.customerId, customerId),
        ne(autoTopUp.userId, userId),
      ),
    );
  const { priceCents } = CREDIT_PACKS[pack];
  const values = {
    enabled: true,
    offReason: null,
    pack,
    priceCents,
    // Per pack: the order holds every unit bought.
    creditMicros: Math.round(order.creditMicros / units),
    thresholdMicros,
    monthlyLimitCents,
    customerId,
    consentId: null,
    lastPriceCents: priceCents * units,
    lastPaidCents: payment.amountPaidCents,
    holdUntil: null,
    noticeDueAt: null,
    switchedAt: sql`now()`,
  };
  await tx
    .insert(autoTopUp)
    .values({ userId, source, ...values })
    .onConflictDoUpdate({
      target: [autoTopUp.source, autoTopUp.userId],
      set: { ...values, updatedAt: sql`now()` },
    });
}

/** The pack an automatic purchase paid for is granted: it is settled. */
export async function settlePaidCharge(
  tx: Transaction,
  order: CreditPackOrderRow,
  payment: CreemPayment,
): Promise<void> {
  if (!order.autoChargeId) {
    return;
  }
  const [charge] = await tx
    .update(autoTopUpCharge)
    .set({
      status: "paid",
      checkoutId: order.checkoutId,
      paidCents: payment.amountPaidCents,
      nextCheckAt: null,
      settledAt: sql`now()`,
      noticeDueAt: sql`now()`,
    })
    .where(
      and(
        eq(autoTopUpCharge.id, order.autoChargeId),
        ne(autoTopUpCharge.status, "paid"),
      ),
    )
    .returning();
  if (charge) {
    await tx
      .update(autoTopUp)
      .set({
        lastPriceCents: charge.priceCents,
        lastPaidCents: payment.amountPaidCents,
      })
      .where(
        and(
          eq(autoTopUp.source, charge.source),
          eq(autoTopUp.userId, charge.userId),
        ),
      );
  }
}

/**
 * The automatic purchase a checkout of the provider's own making belongs
 * to: it carries nothing of ours but the customer we asked it to charge.
 * That id came from the user's own checkout, and one user holds it at a
 * time, so it says whose purchase this is.
 */
export async function chargeBehindCheckout(
  database: Database,
  checkout: { id: string; customerId: string | null },
  pack: string,
): Promise<AutoTopUpChargeRow | null> {
  if (!checkout.customerId) {
    return null;
  }
  const [row] = await database
    .select()
    .from(autoTopUpCharge)
    .where(
      and(
        eq(autoTopUpCharge.source, billingSource()),
        eq(autoTopUpCharge.customerId, checkout.customerId),
        eq(autoTopUpCharge.pack, pack),
        inArray(autoTopUpCharge.status, ["open", "unknown"]),
        or(
          isNull(autoTopUpCharge.checkoutId),
          eq(autoTopUpCharge.checkoutId, checkout.id),
        ),
      ),
    )
    .orderBy(desc(autoTopUpCharge.createdAt))
    .limit(1);
  return row ?? null;
}
