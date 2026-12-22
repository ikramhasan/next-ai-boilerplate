import "server-only";
import { randomUUID } from "node:crypto";
import type { BillingBackend } from "./backend";
import { expectedProduct } from "./catalogue";
import { billingMocked } from "./config";
import {
  parseCheckout,
  parsePayment,
  parseProduct,
  parseSubscription,
} from "./creem-schemas";
import { BillingUpstreamError } from "./errors";
import { SWEEP_PAGE_SIZE } from "./limits";
import {
  type CreditPack,
  currentPackId,
  expectedPackProduct,
  packOfExternalId,
} from "./packs";
import {
  type BillingInterval,
  externalIdOf,
  type PlanChoice,
  planOfExternalId,
} from "./plans";
import { addMonths } from "./state";

/*
 * A scripted, in-process Creem (CREEM_MOCK=true) for tests, e2e and
 * development without a key. Answers have the shapes of the live test API
 * (`test-fixtures/creem/`) and go through the same parsers, and the rules
 * are the ones observed there:
 *
 * - A change within one billing interval keeps the paid period; a change
 *   of interval starts a new period at once.
 * - Only an `active` subscription can be changed, only a
 *   `scheduled_cancel` one resumed, and a cancelled one stays cancelled.
 * - A refund leaves the subscription active and marks its last payment
 *   `refunded`.
 * - A credit pack (a one-time product) is an order with one payment; a
 *   refund marks that payment `refunded` and leaves the order `paid`.
 *
 * State lives on `globalThis` so dev hot reloads keep it. Paying happens
 * on `/settings/billing/mock-checkout`, and time is moved by hand
 * (`mock-controls.ts`): the provider has no test clock either.
 */

interface MockTransaction {
  id: string;
  status: "paid" | "refunded";
  periodStart: number;
}

interface MockSubscription {
  id: string;
  userId: string;
  customerId: string;
  externalId: string;
  status: string;
  periodStart: number;
  periodEnd: number;
  canceledAt: number | null;
  lastTransaction: MockTransaction;
}

interface MockCheckout {
  id: string;
  userId: string;
  externalId: string;
  customerId: string;
  successUrl: string;
  subscriptionId: string | null;
  /** A credit pack's order once paid: its payment's id. */
  order: { id: string; transactionId: string } | null;
  /** How many the buyer bought (1 unless a test says otherwise). */
  units: number;
}

interface MockPayment {
  id: string;
  amountCents: number;
  /** Given back, as the payment shows it. */
  refundedCents: number;
  /** Given back, but not shown on the payment yet (Creem's lag). */
  lagCents: number;
  orderId: string;
}

function paymentStatus(payment: MockPayment): string {
  if (payment.refundedCents >= payment.amountCents) {
    return "refunded";
  }
  return payment.refundedCents > 0 ? "partially_refunded" : "paid";
}

interface MockState {
  subscriptions: Map<string, MockSubscription>;
  checkouts: Map<string, MockCheckout>;
  /** Credit packs' payments, by id. */
  payments: Map<string, MockPayment>;
  /** Every payment of a subscription, by id. */
  charges: Map<string, MockTransaction>;
  /** Customer ids by the email a checkout named. */
  customers: Map<string, string>;
  /** Test hook: every write the app made, in order. */
  calls: string[];
  /** Test hook: the next calls fail with this. */
  failure: Error | null;
}

const globalForMock = globalThis as typeof globalThis & {
  __billingMock?: MockState;
};

function state(): MockState {
  if (!billingMocked()) {
    throw new Error("The billing mock is off (CREEM_MOCK).");
  }
  globalForMock.__billingMock ??= {
    subscriptions: new Map(),
    checkouts: new Map(),
    payments: new Map(),
    charges: new Map(),
    customers: new Map(),
    calls: [],
    failure: null,
  };
  return globalForMock.__billingMock;
}

/** Unique for good, like the provider's: a reset mock never reuses one. */
function nextId(prefix: string): string {
  return `mock_${prefix}_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

const productIdOf = (externalId: string) => `mock_prod_${externalId}`;

function externalIdOfProduct(productId: string): string | null {
  const externalId = productId.replace(/^mock_prod_/, "");
  return planOfExternalId(externalId) || packOfExternalId(externalId)
    ? externalId
    : null;
}

function expectedOf(externalId: string) {
  const choice = planOfExternalId(externalId);
  if (choice) {
    return expectedProduct(choice);
  }
  const pack = packOfExternalId(externalId);
  const current = pack ? currentPackId(pack.id) : null;
  return current ? expectedPackProduct(current) : null;
}

function rawProduct(externalId: string) {
  const expected = expectedOf(externalId);
  if (!expected) {
    return null;
  }
  return {
    ...expected,
    id: productIdOf(externalId),
    object: "product",
    status: "active",
    mode: "test",
  };
}

function rawSubscription(sub: MockSubscription) {
  return {
    id: sub.id,
    object: "subscription",
    product: rawProduct(sub.externalId),
    customer: { id: sub.customerId, object: "customer" },
    status: sub.status,
    current_period_start_date: new Date(sub.periodStart).toISOString(),
    current_period_end_date: new Date(sub.periodEnd).toISOString(),
    canceled_at: sub.canceledAt ? new Date(sub.canceledAt).toISOString() : null,
    metadata: { userId: sub.userId },
    last_transaction: {
      id: sub.lastTransaction.id,
      object: "transaction",
      status: sub.lastTransaction.status,
      period_start: sub.lastTransaction.periodStart,
    },
    mode: "test",
  };
}

function rawCheckout(checkout: MockCheckout, withUrl: boolean) {
  const paid = checkout.subscriptionId !== null || checkout.order !== null;
  return {
    id: checkout.id,
    object: "checkout",
    status: paid ? "completed" : "pending",
    ...(withUrl
      ? {
          checkout_url: `/settings/billing/mock-checkout?checkout=${checkout.id}`,
          product: productIdOf(checkout.externalId),
        }
      : { product: rawProduct(checkout.externalId) }),
    units: checkout.units,
    metadata: { userId: checkout.userId },
    subscription: checkout.subscriptionId,
    // Like the provider's: the order stays `paid` after a refund (the
    // payment says `refunded`).
    ...(checkout.order
      ? {
          order: {
            object: "order",
            id: checkout.order.id,
            status: "paid",
            type: "onetime",
            transaction: checkout.order.transactionId,
          },
        }
      : {}),
    mode: "test",
  };
}

function rawPayment(payment: MockPayment) {
  return {
    id: payment.id,
    object: "transaction",
    amount: payment.amountCents,
    amount_paid: payment.amountCents,
    currency: "USD",
    type: "payment",
    status: paymentStatus(payment),
    refunded_amount: payment.refundedCents > 0 ? payment.refundedCents : null,
    order: payment.orderId,
    description: "One-time payment",
    mode: "test",
  };
}

/** A payment for a subscription's period, kept so it can be asked for. */
function chargeFor(periodStart: number): MockTransaction {
  const charge: MockTransaction = {
    id: nextId("tran"),
    status: "paid",
    periodStart,
  };
  state().charges.set(charge.id, charge);
  return charge;
}

const CHARGE_CENTS = 2000;

function rawCharge({ id, status }: MockTransaction) {
  return {
    id,
    status,
    amount_paid: CHARGE_CENTS,
    refunded_amount: status === "refunded" ? CHARGE_CENTS : null,
  };
}

function periodEndFrom(start: number, interval: BillingInterval): number {
  return addMonths(new Date(start), interval === "year" ? 12 : 1).getTime();
}

function refuse(message: string, code?: string): never {
  throw new BillingUpstreamError(`Creem (mock) answered 400: ${message}`, {
    retryable: false,
    status: 400,
    ...(code ? { code } : {}),
  });
}

function known(subscriptionId: string): MockSubscription {
  const sub = state().subscriptions.get(subscriptionId);
  if (!sub) {
    throw new BillingUpstreamError("Creem (mock) answered 404.", {
      retryable: false,
      status: 404,
    });
  }
  return sub;
}

function failIfAsked() {
  const { failure } = state();
  if (failure) {
    throw failure;
  }
}

function choiceOfSubscription(sub: MockSubscription): PlanChoice {
  const choice = planOfExternalId(sub.externalId);
  if (!choice) {
    throw new Error(`The mock holds an unknown product: ${sub.externalId}`);
  }
  return choice;
}

const backend: BillingBackend = {
  async findProduct(externalId) {
    failIfAsked();
    const raw = rawProduct(externalId);
    return raw ? parseProduct(raw) : null;
  },

  async createCheckout({ productId, userId, customerEmail, successUrl }) {
    failIfAsked();
    const mock = state();
    const externalId = externalIdOfProduct(productId);
    if (!externalId) {
      refuse("Product does not exist");
    }
    const customerId = mock.customers.get(customerEmail) ?? nextId("cust");
    mock.customers.set(customerEmail, customerId);
    const checkout: MockCheckout = {
      id: nextId("ch"),
      userId,
      externalId,
      customerId,
      successUrl,
      subscriptionId: null,
      order: null,
      units: 1,
    };
    mock.checkouts.set(checkout.id, checkout);
    mock.calls.push(`checkout:${externalId}`);
    return parseCheckout(rawCheckout(checkout, true));
  },

  async getCheckout(checkoutId) {
    failIfAsked();
    const checkout = state().checkouts.get(checkoutId);
    return checkout ? parseCheckout(rawCheckout(checkout, false)) : null;
  },

  async getPayment(transactionId) {
    failIfAsked();
    const charge = state().charges.get(transactionId);
    if (charge) {
      return parsePayment(rawCharge(charge));
    }
    const payment = state().payments.get(transactionId);
    return payment ? parsePayment(rawPayment(payment)) : null;
  },

  async getSubscription(subscriptionId) {
    failIfAsked();
    const sub = state().subscriptions.get(subscriptionId);
    return sub ? parseSubscription(rawSubscription(sub)) : null;
  },

  async listSubscriptions(page) {
    failIfAsked();
    const all = [...state().subscriptions.values()];
    const start = (page - 1) * SWEEP_PAGE_SIZE;
    return {
      items: all
        .slice(start, start + SWEEP_PAGE_SIZE)
        .map((sub) => parseSubscription(rawSubscription(sub))),
      skipped: 0,
      nextPage: start + SWEEP_PAGE_SIZE < all.length ? page + 1 : null,
    };
  },

  async changeProduct(subscriptionId, productId, proration) {
    failIfAsked();
    const sub = known(subscriptionId);
    const externalId = externalIdOfProduct(productId);
    if (!externalId) {
      refuse("Product does not exist");
    }
    if (sub.status !== "active") {
      refuse(
        "This subscription must be active before it can be modified.",
        "subscription_not_active",
      );
    }
    const from = choiceOfSubscription(sub);
    const to = planOfExternalId(externalId);
    const now = Date.now();
    sub.externalId = externalId;
    if (to && to.interval !== from.interval) {
      // Another interval: a new period starts now, paid in full.
      sub.periodStart = now;
      sub.periodEnd = periodEndFrom(now, to.interval);
      sub.lastTransaction = chargeFor(now);
    } else if (proration === "charge") {
      sub.lastTransaction = chargeFor(sub.periodStart);
    }
    state().calls.push(`change:${externalId}:${proration}`);
  },

  async cancel(subscriptionId, when) {
    failIfAsked();
    const sub = known(subscriptionId);
    if (sub.status === "canceled") {
      refuse("Subscription cannot be canceled in state: canceled");
    }
    if (when === "now") {
      sub.status = "canceled";
      sub.canceledAt = Date.now();
    } else {
      sub.status = "scheduled_cancel";
    }
    state().calls.push(`cancel:${when}`);
  },

  async resume(subscriptionId) {
    failIfAsked();
    const sub = known(subscriptionId);
    if (sub.status !== "scheduled_cancel") {
      refuse(`Cannot resume subscription in ${sub.status} status`);
    }
    sub.status = "active";
    state().calls.push("resume");
  },

  async portalLink(customerId) {
    failIfAsked();
    state().calls.push(`portal:${customerId}`);
    // The real one is the provider's own page; the mock has none.
    return "/settings/billing";
  },

  async refund(transactionId) {
    failIfAsked();
    const charge = state().charges.get(transactionId);
    if (charge) {
      charge.status = "refunded";
    }
    const payment = state().payments.get(transactionId);
    if (payment) {
      payment.refundedCents = payment.amountCents;
    }
    state().calls.push(`refund:${transactionId}`);
  },
};

export function getMockBackend(): BillingBackend {
  state();
  return backend;
}

/*
 * What only the mock can do: the customer paying, and time passing.
 * `mock-controls.ts` calls these and then delivers the matching webhook
 * through the real path.
 */

/** The customer pays the checkout: a subscription begins. */
export function mockPayCheckout(checkoutId: string): {
  subscription: unknown;
  successUrl: string;
  userId: string;
} | null {
  const mock = state();
  const checkout = mock.checkouts.get(checkoutId);
  const choice = checkout ? planOfExternalId(checkout.externalId) : null;
  if (!(checkout && choice) || checkout.subscriptionId) {
    return null;
  }
  const now = Date.now();
  const sub: MockSubscription = {
    id: nextId("sub"),
    userId: checkout.userId,
    customerId: checkout.customerId,
    externalId: checkout.externalId,
    status: "active",
    periodStart: now,
    periodEnd: periodEndFrom(now, choice.interval),
    canceledAt: null,
    lastTransaction: chargeFor(now),
  };
  mock.subscriptions.set(sub.id, sub);
  checkout.subscriptionId = sub.id;
  const url = new URL(checkout.successUrl);
  url.searchParams.set("checkout_id", checkout.id);
  url.searchParams.set("subscription_id", sub.id);
  return {
    subscription: rawSubscription(sub),
    successUrl: url.toString(),
    userId: checkout.userId,
  };
}

/** When the subscription's period in force began; null when unknown. */
export function mockPeriodStart(subscriptionId: string): number | null {
  return state().subscriptions.get(subscriptionId)?.periodStart ?? null;
}

/** Who a mock checkout was made for, and what for: a plan or a pack. */
export function mockCheckoutOf(checkoutId: string): {
  userId: string;
  choice: PlanChoice | null;
  pack: CreditPack | null;
  paid: boolean;
} | null {
  const checkout = state().checkouts.get(checkoutId);
  if (!checkout) {
    return null;
  }
  const choice = planOfExternalId(checkout.externalId);
  const pack = packOfExternalId(checkout.externalId);
  return choice || pack
    ? {
        userId: checkout.userId,
        choice,
        pack,
        paid: checkout.subscriptionId !== null || checkout.order !== null,
      }
    : null;
}

/** The customer pays a credit pack's checkout: an order with one payment. */
export function mockPayPackCheckout(
  checkoutId: string,
  { units = 1 }: { units?: number } = {},
): {
  checkout: unknown;
  successUrl: string;
} | null {
  const mock = state();
  const checkout = mock.checkouts.get(checkoutId);
  const pack = checkout ? packOfExternalId(checkout.externalId) : null;
  if (!(checkout && pack) || checkout.order) {
    return null;
  }
  checkout.units = units;
  const payment: MockPayment = {
    id: nextId("tran"),
    amountCents: pack.priceCents * units,
    refundedCents: 0,
    lagCents: 0,
    orderId: nextId("ord"),
  };
  mock.payments.set(payment.id, payment);
  checkout.order = { id: payment.orderId, transactionId: payment.id };
  const url = new URL(checkout.successUrl);
  url.searchParams.set("checkout_id", checkout.id);
  url.searchParams.set("order_id", payment.orderId);
  return { checkout: rawCheckout(checkout, false), successUrl: url.toString() };
}

function packPayment(checkoutId: string) {
  const mock = state();
  const checkout = mock.checkouts.get(checkoutId);
  const payment = checkout?.order
    ? mock.payments.get(checkout.order.transactionId)
    : undefined;
  return checkout && payment ? { checkout, payment } : null;
}

/**
 * The merchant refunds a paid credit pack, in full or `cents` of it.
 * Returns the webhook the provider sends (its transaction as it was
 * before the refund, like Creem's), or null when nothing is left to
 * refund. `lagging`: the payment does not show the refund yet, as Creem's
 * may not for a moment after the webhook (`mockSettlePackRefunds`).
 */
export function mockRefundPack(
  checkoutId: string,
  { cents, lagging = false }: { cents?: number; lagging?: boolean } = {},
): { type: string; object: unknown } | null {
  const found = packPayment(checkoutId);
  if (!found) {
    return null;
  }
  const { checkout, payment } = found;
  const left = payment.amountCents - payment.refundedCents - payment.lagCents;
  const amount = Math.min(cents ?? left, left);
  if (amount <= 0) {
    return null;
  }
  const before = rawPayment(payment);
  if (lagging) {
    payment.lagCents += amount;
  } else {
    payment.refundedCents += amount;
  }
  state().calls.push(`refund:${payment.id}`);
  return {
    type: "refund.created",
    object: {
      id: nextId("ref"),
      object: "refund",
      status: "succeeded",
      refund_amount: amount,
      transaction: before,
      checkout: { id: checkout.id, object: "checkout" },
      order: { id: payment.orderId, object: "order" },
    },
  };
}

/** The payment catches up with the refunds it did not show yet. */
export function mockSettlePackRefunds(checkoutId: string): void {
  const found = packPayment(checkoutId);
  if (found) {
    found.payment.refundedCents += found.payment.lagCents;
    found.payment.lagCents = 0;
  }
}

/** The buyer's bank disputes a paid credit pack: the webhook it sends. */
export function mockDisputePack(
  checkoutId: string,
): { type: string; object: unknown } | null {
  const found = packPayment(checkoutId);
  return found
    ? {
        type: "dispute.created",
        object: {
          id: nextId("disp"),
          object: "dispute",
          transaction: rawPayment(found.payment),
          checkout: { id: checkoutId, object: "checkout" },
        },
      }
    : null;
}

export type MockLifecycleStep =
  /**
   * A new period begins now, paid for (or a cancellation lands). The mock
   * cannot move the clock, so this is not a renewal at the old period's
   * end but a period restarted inside it: the app carries over what was
   * used ahead of time, as it does when the provider restarts a period.
   * Renewals at a period's real end are tested with the time passed in
   * (`integration/billing.test.ts`).
   */
  | "renew"
  /** The renewal's payment fails. */
  | "fail-payment"
  /** A failed payment is retried and goes through. */
  | "recover"
  /** The merchant refunds the current period's payment. */
  | "refund"
  /** The customer's bank disputes the payment. */
  | "dispute";

/**
 * Move a subscription through one step of its life. Returns the webhook
 * the provider would send (type and object), or null for an unknown
 * subscription or a step that does not apply.
 */
export function mockLifecycle(
  subscriptionId: string,
  step: MockLifecycleStep,
): { type: string; object: unknown } | null {
  const sub = state().subscriptions.get(subscriptionId);
  if (!sub || sub.status === "canceled") {
    return null;
  }
  const { interval } = choiceOfSubscription(sub);
  switch (step) {
    case "renew": {
      if (sub.status === "scheduled_cancel") {
        sub.status = "canceled";
        sub.canceledAt = Date.now();
        return { type: "subscription.canceled", object: rawSubscription(sub) };
      }
      // The period that just ended becomes the past: the new one starts
      // now, as it would if the clock had reached the old one's end.
      const now = Date.now();
      sub.periodStart = now;
      sub.periodEnd = periodEndFrom(now, interval);
      sub.status = "active";
      sub.lastTransaction = chargeFor(now);
      return { type: "subscription.paid", object: rawSubscription(sub) };
    }
    case "fail-payment":
      sub.status = "past_due";
      return { type: "subscription.past_due", object: rawSubscription(sub) };
    case "recover":
      if (sub.status !== "past_due" && sub.status !== "unpaid") {
        return null;
      }
      sub.status = "active";
      return { type: "subscription.paid", object: rawSubscription(sub) };
    case "refund":
      sub.lastTransaction.status = "refunded";
      return {
        type: "refund.created",
        object: {
          id: nextId("ref"),
          object: "refund",
          status: "succeeded",
          transaction: {
            id: sub.lastTransaction.id,
            subscription: sub.id,
          },
          subscription: rawSubscription(sub),
        },
      };
    case "dispute":
      return {
        type: "dispute.created",
        object: {
          id: nextId("disp"),
          object: "dispute",
          transaction: {
            id: sub.lastTransaction.id,
            subscription: sub.id,
          },
        },
      };
  }
}

/** Test hooks. */

/**
 * Put a subscription into the mock as if the provider had it, in any
 * state and period (tests move time by choosing the dates).
 */
export function mockPutSubscription(input: {
  id: string;
  userId: string;
  choice: PlanChoice;
  status: string;
  periodStart: Date;
  periodEnd: Date;
  customerId?: string;
  canceledAt?: Date | null;
  /** The last payment; by default one that paid for the period. */
  payment?: { status: "paid" | "refunded"; periodStart: Date };
}): void {
  state().subscriptions.set(input.id, {
    id: input.id,
    userId: input.userId,
    customerId: input.customerId ?? `mock_cust_${input.userId}`,
    externalId: externalIdOf(input.choice),
    status: input.status,
    periodStart: input.periodStart.getTime(),
    periodEnd: input.periodEnd.getTime(),
    canceledAt: input.canceledAt?.getTime() ?? null,
    lastTransaction: {
      id: nextId("tran"),
      status: input.payment?.status ?? "paid",
      periodStart: (input.payment?.periodStart ?? input.periodStart).getTime(),
    },
  });
}

export function mockRemoveSubscription(subscriptionId: string): void {
  state().subscriptions.delete(subscriptionId);
}

export function mockCalls(): string[] {
  return state().calls;
}

export function mockFailNext(failure: Error | null): void {
  state().failure = failure;
}

export function resetBillingMock(): void {
  if (globalForMock.__billingMock) {
    delete globalForMock.__billingMock;
  }
}
