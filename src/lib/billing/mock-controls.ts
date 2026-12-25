import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { autoTopUp, creditPackOrder } from "@/db/schema/billing";
import { webhookSecret } from "./config";
import {
  type MockCardBehaviour,
  type MockLifecycleStep,
  mockCheckoutOf,
  mockLifecycle,
  mockPayCheckout,
  mockPayPackCheckout,
  mockPeriodStart,
  mockRefundPack,
  mockSavedCard,
  mockSettleSavedCard,
} from "./mock-backend";
import { signWebhookBody } from "./signature";
import { findLiveSubscription } from "./sync";
import { acceptWebhook } from "./webhook";

/*
 * The mock's side of the story (CREEM_MOCK=true): a customer paying on
 * the mock checkout page, and a subscription moving through its life when
 * a test says so. Each step changes the mock's state and then delivers
 * the webhook the provider would send, signed, through the same
 * `acceptWebhook` the real route uses.
 */

/** Long enough that a test sees the result when the call returns. */
const DELIVERY_BUDGET_MS = 30_000;
/** Apart by more than the second two period starts may differ by. */
const DISTINCT_PERIOD_MS = 1100;

/** Deliver one webhook as the provider would: signed, through the real path. */
export async function deliverMockWebhook(
  type: string,
  object: unknown,
): Promise<void> {
  const secret = webhookSecret();
  if (!secret) {
    throw new Error("The billing mock has no webhook secret.");
  }
  const rawBody = JSON.stringify({
    id: `mock_evt_${randomUUID()}`,
    eventType: type,
    created_at: Date.now(),
    object,
  });
  const verdict = await acceptWebhook(
    rawBody,
    signWebhookBody(rawBody, secret),
    DELIVERY_BUDGET_MS,
  );
  if (verdict !== "accepted") {
    throw new Error(`The mock's own webhook was refused: ${verdict}`);
  }
}

/**
 * The signed-in user pays their mock checkout. Returns where the provider
 * would send them back to, or null when the checkout is not theirs to pay
 * (unknown, someone else's, paid already).
 */
export async function payMockCheckout(
  userId: string,
  checkoutId: string,
): Promise<string | null> {
  const checkout = mockCheckoutOf(checkoutId);
  if (!checkout || checkout.userId !== userId || checkout.paid) {
    return null;
  }
  if (checkout.pack) {
    const bought = mockPayPackCheckout(checkoutId);
    if (!bought) {
      return null;
    }
    await deliverMockWebhook("checkout.completed", bought.checkout);
    return bought.successUrl;
  }
  const paid = mockPayCheckout(checkoutId);
  if (!paid) {
    return null;
  }
  // The order Creem really sends them in: paid first, then completed.
  await deliverMockWebhook("subscription.paid", paid.subscription);
  await deliverMockWebhook("checkout.completed", {
    id: checkoutId,
    object: "checkout",
    status: "completed",
    subscription: paid.subscription,
    metadata: { userId },
  });
  return paid.successUrl;
}

/** Move the signed-in user's own subscription one step (tests, e2e). */
export async function stepMockSubscription(
  userId: string,
  step: MockLifecycleStep,
): Promise<boolean> {
  const row = await findLiveSubscription(userId);
  if (row && step === "renew") {
    // A period never renews in the second it began. A test that renews
    // right after subscribing waits out the rest of that second, so the
    // new period is a different one (periods are told apart to the
    // second, `sameInstant`).
    const begun = mockPeriodStart(row.subscriptionId) ?? 0;
    const wait = begun + DISTINCT_PERIOD_MS - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  const event = row ? mockLifecycle(row.subscriptionId, step) : null;
  if (!event) {
    return false;
  }
  await deliverMockWebhook(event.type, event.object);
  return true;
}

/** Refund the signed-in user's latest paid credit pack (tests, e2e). */
export async function refundMockPack(userId: string): Promise<boolean> {
  const [order] = await db
    .select({ checkoutId: creditPackOrder.checkoutId })
    .from(creditPackOrder)
    .where(
      and(
        eq(creditPackOrder.source, "mock"),
        eq(creditPackOrder.userId, userId),
        eq(creditPackOrder.status, "paid"),
      ),
    )
    .orderBy(desc(creditPackOrder.paidAt))
    .limit(1);
  const event = order ? mockRefundPack(order.checkoutId) : null;
  if (!event) {
    return false;
  }
  await deliverMockWebhook(event.type, event.object);
  return true;
}

const CARD_STEPS = {
  "card-pays": "pays",
  "card-declines": "declines",
  "card-waits": "waits",
  "card-answer-lost": "answer-lost",
  "card-revoked": { refuses: "consent_revoked" },
} as const satisfies Record<string, MockCardBehaviour>;

export const MOCK_CARD_STEPS = [
  "card-pays",
  "card-declines",
  "card-waits",
  "card-answer-lost",
  "card-revoked",
  // The bank decides a charge it was confirming.
  "bank-confirms",
  "bank-declines",
] as const;

/** Change what the signed-in user's saved card does (tests, e2e). */
export async function stepMockCard(
  userId: string,
  step: (typeof MOCK_CARD_STEPS)[number],
): Promise<boolean> {
  const [row] = await db
    .select({ customerId: autoTopUp.customerId })
    .from(autoTopUp)
    .where(and(eq(autoTopUp.source, "mock"), eq(autoTopUp.userId, userId)));
  if (!row?.customerId) {
    return false;
  }
  if (step !== "bank-confirms" && step !== "bank-declines") {
    return mockSavedCard(row.customerId, CARD_STEPS[step]);
  }
  const event = mockSettleSavedCard(
    row.customerId,
    step === "bank-confirms" ? "paid" : "declined",
  );
  if (event) {
    await deliverMockWebhook(event.type, event.object);
  }
  return event !== null;
}
