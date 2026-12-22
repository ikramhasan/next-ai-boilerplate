import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { productProblems } from "./catalogue";
import {
  parseCheckout,
  parseErrorBody,
  parsePayment,
  parsePortalLink,
  parseProduct,
  parseSearchPage,
  parseSubscription,
  parseWebhookEvent,
} from "./creem-schemas";
import { packOfExternalId } from "./packs";
import { planOfExternalId } from "./plans";
import { isPeriodRefunded } from "./state";

/*
 * The parsers against what Creem really sent: webhook deliveries and REST
 * answers recorded from the test store (`test-fixtures/creem/`, ids
 * replaced). If Creem changes a shape, `integration/creem-live.test.ts`
 * notices; these keep our reading of the recorded ones honest.
 */

function fixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`../../../test-fixtures/creem/${name}.json`, import.meta.url),
      "utf8",
    ),
  );
}

const USER_ID = "00000000-0000-7000-8000-000000000001";

describe("subscriptions", () => {
  it("reads a subscription out of a search page", () => {
    const { items, nextPage } = parseSearchPage(
      fixture("api-subscription-search"),
    );
    expect(nextPage).toBeNull();
    expect(items).toHaveLength(1);
    const snapshot = parseSubscription(items[0]);
    expect(snapshot).toMatchObject({
      status: "active",
      externalId: "plus-monthly",
      userId: USER_ID,
    });
    expect(snapshot.currentPeriodStart).toEqual(
      new Date("2026-12-15T23:57:58.689Z"),
    );
    expect(snapshot.currentPeriodEnd).toEqual(
      new Date("2027-01-15T23:57:58.689Z"),
    );
    // Transactions carry epoch milliseconds, subscriptions ISO strings.
    expect(snapshot.lastTransaction?.periodStart).toEqual(
      snapshot.currentPeriodStart,
    );
    expect(planOfExternalId(snapshot.externalId)).toEqual({
      plan: "plus",
      interval: "month",
    });
  });

  it("reads a cancelled subscription whose last payment was refunded", () => {
    const snapshot = parseSubscription(
      fixture("api-subscription-canceled-refunded"),
    );
    expect(snapshot.status).toBe("canceled");
    expect(snapshot.canceledAt).toBeInstanceOf(Date);
    expect(snapshot.lastTransaction?.status).toBe("refunded");
    // An immediate cancellation leaves the period's end in the future:
    // the status, not the dates, says it is over.
    expect(snapshot.currentPeriodEnd > (snapshot.canceledAt as Date)).toBe(
      true,
    );
    expect(isPeriodRefunded(snapshot)).toBe(true);
  });

  it("reads the subscription inside every subscription webhook", () => {
    for (const name of [
      "webhook-subscription-paid-first",
      "webhook-subscription-update-upgrade",
      "webhook-subscription-scheduled-cancel",
      "webhook-subscription-active-resumed",
      "webhook-subscription-canceled",
    ]) {
      const body = fixture(name) as { object: unknown };
      const snapshot = parseSubscription(body.object);
      expect(snapshot.userId, name).toBe(USER_ID);
      expect(planOfExternalId(snapshot.externalId), name).not.toBeNull();
    }
  });

  it("takes only a real user id from the metadata", () => {
    const body = fixture("webhook-subscription-paid-first") as {
      object: Record<string, unknown>;
    };
    for (const metadata of [
      null,
      {},
      { userId: 42 },
      { userId: "not-a-uuid" },
      { userId: '\'; drop table "user"; --' },
    ]) {
      expect(parseSubscription({ ...body.object, metadata }).userId).toBeNull();
    }
    expect(
      parseSubscription({
        ...body.object,
        metadata: { userId: USER_ID.toUpperCase() },
      }).userId,
    ).toBe(USER_ID);
  });

  it("refuses a subscription without what decisions are made from", () => {
    const body = fixture("webhook-subscription-paid-first") as {
      object: Record<string, unknown>;
    };
    for (const missing of [
      "id",
      "status",
      "product",
      "customer",
      "current_period_start_date",
      "current_period_end_date",
    ]) {
      const { [missing]: _, ...rest } = body.object;
      expect(() => parseSubscription(rest), missing).toThrow();
    }
    expect(() =>
      parseSubscription({
        ...body.object,
        current_period_end_date: "not a date",
      }),
    ).toThrow();
    // A product id alone cannot be mapped to a plan.
    expect(() =>
      parseSubscription({ ...body.object, product: "prod_1" }),
    ).toThrow();
  });
});

describe("webhook events", () => {
  it("finds the subscription an event is about, whatever its type", () => {
    const cases: [string, string][] = [
      ["webhook-subscription-paid-first", "subscription.paid"],
      ["webhook-checkout-completed", "checkout.completed"],
      ["webhook-subscription-update-upgrade", "subscription.update"],
      [
        "webhook-subscription-scheduled-cancel",
        "subscription.scheduled_cancel",
      ],
      ["webhook-subscription-active-resumed", "subscription.active"],
      ["webhook-refund-created-proration", "refund.created"],
      ["webhook-refund-created-merchant", "refund.created"],
      ["webhook-subscription-canceled", "subscription.canceled"],
    ];
    const ids = new Set<string>();
    for (const [name, type] of cases) {
      const event = parseWebhookEvent(fixture(name));
      expect(event.type, name).toBe(type);
      expect(event.id, name).toMatch(/^evt_/);
      expect(event.subscriptionId, name).toMatch(/^sub_/);
      ids.add(event.subscriptionId as string);
    }
    // They were all recorded from one subscription.
    expect(ids.size).toBe(1);
  });

  it("finds the subscription through a dispute's transaction", () => {
    expect(
      parseWebhookEvent({
        id: "evt_1",
        eventType: "dispute.created",
        object: {
          id: "disp_1",
          object: "dispute",
          transaction: { id: "tran_1", subscription: "sub_9" },
        },
      }),
    ).toMatchObject({ subscriptionId: "sub_9", transactionId: "tran_1" });
  });

  it("has no subscription for an event about something else", () => {
    for (const object of [
      { id: "ch_1", object: "checkout", order: { type: "onetime" } },
      { id: "ref_1", transaction: { id: "tran_1", subscription: null } },
      { id: "cct_1", object: "customer_credits_grant" },
    ]) {
      expect(
        parseWebhookEvent({
          id: "evt_1",
          eventType: "checkout.completed",
          object,
        }).subscriptionId,
      ).toBeNull();
    }
    expect(
      parseWebhookEvent({
        id: "evt_1",
        eventType: "subscription.paid",
        object: { id: 5 },
      }).subscriptionId,
    ).toBeNull();
  });

  it("refuses a body that is not an event", () => {
    for (const body of [
      null,
      "text",
      [],
      {},
      { id: "evt_1" },
      { id: "", eventType: "subscription.paid", object: {} },
      { id: "evt_1", eventType: "subscription.paid" },
      { id: "evt_1", eventType: "subscription.paid", object: "sub_1" },
    ]) {
      expect(() => parseWebhookEvent(body)).toThrow();
    }
  });
});

describe("products, checkouts and the rest", () => {
  it("finds the store's product for a plan, and it matches the plan", () => {
    const { items } = parseSearchPage(fixture("api-products-search"));
    const product = parseProduct(items[0]);
    expect(product.external_id).toBe("plus-monthly");
    expect(
      productProblems(product, { plan: "plus", interval: "month" }),
    ).toEqual([]);
  });

  it("reads a completed checkout: whose it was and what it bought", () => {
    const checkout = parseCheckout(fixture("api-checkout-completed"));
    expect(checkout.userId).toBe(USER_ID);
    expect(checkout.subscriptionId).toMatch(/^sub_/);
    // The link is given only when the checkout is created.
    expect(checkout.url).toBeNull();
  });

  it("reads a pending checkout as not paid", () => {
    const checkout = parseCheckout({
      id: "ch_1",
      status: "pending",
      checkout_url: "https://creem.io/test/checkout/prod_1/ch_1",
      metadata: { userId: USER_ID },
    });
    expect(checkout.subscriptionId).toBeNull();
    expect(checkout.url).toBe("https://creem.io/test/checkout/prod_1/ch_1");
  });

  it("reads the portal link", () => {
    expect(
      parsePortalLink({
        customer_portal_link: "https://creem.io/test/my-orders/login/x",
        expires_at: "2027-01-01T00:00:00.000Z",
      }),
    ).toBe("https://creem.io/test/my-orders/login/x");
    expect(() => parsePortalLink({})).toThrow();
  });

  it("reads Creem's error bodies, one message or several", () => {
    expect(
      parseErrorBody({
        status: 400,
        code: "subscription_not_active",
        message: [
          "This subscription must be active before it can be modified.",
        ],
      }),
    ).toEqual({
      code: "subscription_not_active",
      message: "This subscription must be active before it can be modified.",
    });
    expect(
      parseErrorBody({
        status: 400,
        message: "Cannot resume subscription in canceled status",
      }),
    ).toEqual({
      code: undefined,
      message: "Cannot resume subscription in canceled status",
    });
    expect(parseErrorBody("<html>bad gateway</html>")).toEqual({
      code: undefined,
      message: "",
    });
  });
});

describe("credit packs", () => {
  it("reads a paid one-time checkout: the pack, the order and its payment", () => {
    const checkout = parseCheckout(fixture("api-checkout-pack-completed"));
    expect(checkout).toMatchObject({
      id: "ch_packfixture01",
      status: "completed",
      subscriptionId: null,
      productExternalId: "credits-1000",
      units: 1,
      userId: "00000000-0000-7000-8000-0000000000aa",
      order: {
        id: "ord_packfixture01",
        status: "paid",
        transactionId: "tran_packfixture01",
      },
    });
    expect(packOfExternalId(checkout.productExternalId)?.credits).toBe(1000);
  });

  it("reads a checkout just made: no order, the product as an id", () => {
    const checkout = parseCheckout({
      id: "ch_1",
      object: "checkout",
      product: "prod_1",
      units: 1,
      status: "pending",
      checkout_url: "https://creem.io/test/checkout/prod_1/ch_1",
      metadata: { userId: USER_ID },
    });
    expect(checkout).toMatchObject({
      status: "pending",
      productExternalId: null,
      order: null,
      url: "https://creem.io/test/checkout/prod_1/ch_1",
    });
  });

  it("reads a payment before and after its refund", () => {
    expect(parsePayment(fixture("api-transaction-pack-paid"))).toEqual({
      id: "tran_packfixture01",
      status: "paid",
      amountPaidCents: 1000,
      refundedCents: 0,
      orderId: "ord_packfixture01",
    });
    expect(parsePayment(fixture("api-transaction-pack-refunded"))).toEqual({
      id: "tran_packfixture01",
      status: "refunded",
      amountPaidCents: 1000,
      refundedCents: 1000,
      orderId: "ord_packfixture01",
    });
  });

  it("finds the checkout of a pack's webhooks, never a subscription", () => {
    for (const [name, type] of [
      ["webhook-checkout-completed-pack", "checkout.completed"],
      ["webhook-refund-created-pack", "refund.created"],
    ] as const) {
      const event = parseWebhookEvent(fixture(name));
      expect(event.type, name).toBe(type);
      expect(event.subscriptionId, name).toBeNull();
      expect(event.checkoutId, name).toBe("ch_packfixture01");
    }
  });

  it("leaves the checkout off a subscription's events", () => {
    const event = parseWebhookEvent(fixture("webhook-checkout-completed"));
    expect(event.subscriptionId).toMatch(/^sub_/);
    expect(event.checkoutId).toBeNull();
  });
});
