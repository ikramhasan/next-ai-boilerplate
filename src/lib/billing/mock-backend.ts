import "server-only";
import { randomUUID } from "node:crypto";
import type { BillingBackend } from "./backend";
import { expectedProduct } from "./catalogue";
import { billingMocked } from "./config";
import {
  parseCheckout,
  parseProduct,
  parseSubscription,
} from "./creem-schemas";
import { BillingUpstreamError } from "./errors";
import { SWEEP_PAGE_SIZE } from "./limits";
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
}

interface MockState {
  subscriptions: Map<string, MockSubscription>;
  checkouts: Map<string, MockCheckout>;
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
  return planOfExternalId(externalId) ? externalId : null;
}

function rawProduct(externalId: string) {
  const choice = planOfExternalId(externalId);
  if (!choice) {
    return null;
  }
  return {
    ...expectedProduct(choice),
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
  return {
    id: checkout.id,
    object: "checkout",
    status: checkout.subscriptionId ? "completed" : "pending",
    ...(withUrl
      ? {
          checkout_url: `/settings/billing/mock-checkout?checkout=${checkout.id}`,
        }
      : {}),
    metadata: { userId: checkout.userId },
    subscription: checkout.subscriptionId,
    mode: "test",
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
      sub.lastTransaction = {
        id: nextId("tran"),
        status: "paid",
        periodStart: now,
      };
    } else if (proration === "charge") {
      sub.lastTransaction = {
        id: nextId("tran"),
        status: "paid",
        periodStart: sub.periodStart,
      };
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
    for (const sub of state().subscriptions.values()) {
      if (sub.lastTransaction.id === transactionId) {
        sub.lastTransaction.status = "refunded";
      }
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
    lastTransaction: { id: nextId("tran"), status: "paid", periodStart: now },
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

/** Who a mock checkout was made for, and what for. */
export function mockCheckoutOf(
  checkoutId: string,
): { userId: string; choice: PlanChoice; paid: boolean } | null {
  const checkout = state().checkouts.get(checkoutId);
  const choice = checkout ? planOfExternalId(checkout.externalId) : null;
  return checkout && choice
    ? {
        userId: checkout.userId,
        choice,
        paid: checkout.subscriptionId !== null,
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
      sub.lastTransaction = {
        id: nextId("tran"),
        status: "paid",
        periodStart: now,
      };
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
