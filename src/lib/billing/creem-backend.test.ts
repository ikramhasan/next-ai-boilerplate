import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createCreemBackend } from "./creem-backend";
import { BillingUpstreamError } from "./errors";

vi.mock("server-only", () => ({}));

/*
 * The Creem client against a scripted `fetch`: what it sends (the paths,
 * the key in a header, snake_case bodies) and how it reads what comes
 * back (recorded answers from the test API, and every way a request
 * fails). No network.
 */

function fixture(name: string): string {
  return readFileSync(
    new URL(`../../../test-fixtures/creem/${name}.json`, import.meta.url),
    "utf8",
  );
}

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
}

/** A `fetch` that answers from a queue and records what it was asked. */
function scripted(...answers: (Response | Error)[]) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: URL | RequestInfo, init?: RequestInit) => {
    calls.push({
      method: init?.method ?? "GET",
      url: new URL(String(input)),
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const answer = answers.shift();
    if (!answer) {
      throw new Error("no more answers scripted");
    }
    if (answer instanceof Error) {
      throw answer;
    }
    return answer;
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const TEST_KEY = "creem_test_abc";

afterEach(() => {
  vi.useRealTimers();
});

describe("where and how it asks", () => {
  it("talks to the test API with a test key and the live API otherwise", async () => {
    for (const [apiKey, origin] of [
      [TEST_KEY, "https://test-api.creem.io"],
      ["creem_live_abc", "https://api.creem.io"],
    ] as const) {
      const { fetchImpl, calls } = scripted(json(null, 404));
      await createCreemBackend({ apiKey, fetchImpl }).getSubscription("sub_1");
      expect(calls[0]?.url.origin).toBe(origin);
      expect(calls[0]?.headers["x-api-key"]).toBe(apiKey);
      // The key travels in a header only.
      expect(calls[0]?.url.toString()).not.toContain(apiKey);
    }
  });

  it("makes a checkout tied to our user, by the account's email", async () => {
    const { fetchImpl, calls } = scripted(
      json({
        id: "ch_1",
        status: "pending",
        checkout_url: "https://creem.io/test/checkout/prod_1/ch_1",
        metadata: { userId: "00000000-0000-7000-8000-000000000001" },
      }),
    );
    const checkout = await createCreemBackend({
      apiKey: TEST_KEY,
      fetchImpl,
    }).createCheckout({
      productId: "prod_1",
      userId: "00000000-0000-7000-8000-000000000001",
      customerEmail: "someone@example.com",
      successUrl: "http://localhost:3000/settings/billing",
    });
    expect(calls[0]).toMatchObject({
      method: "POST",
      body: {
        product_id: "prod_1",
        success_url: "http://localhost:3000/settings/billing",
        customer: { email: "someone@example.com" },
        metadata: { userId: "00000000-0000-7000-8000-000000000001" },
      },
    });
    expect(calls[0]?.url.pathname).toBe("/v1/checkouts");
    expect(checkout.url).toBe("https://creem.io/test/checkout/prod_1/ch_1");
  });

  it("sends each change of a subscription as Creem names it", async () => {
    const { fetchImpl, calls } = scripted(
      json({}),
      json({}),
      json({}),
      json({}),
      json({}),
      json({ status: "pending" }),
      json({ customer_portal_link: "https://creem.io/test/my-orders/login/x" }),
    );
    const backend = createCreemBackend({ apiKey: TEST_KEY, fetchImpl });
    await backend.changeProduct("sub_1", "prod_2", "charge");
    await backend.changeProduct("sub_1", "prod_3", "none");
    await backend.cancel("sub_1", "period-end");
    await backend.cancel("sub_1", "now");
    await backend.resume("sub_1");
    await backend.refund("tran_1");
    expect(await backend.portalLink("cust_1")).toBe(
      "https://creem.io/test/my-orders/login/x",
    );
    expect(
      calls.map((call) => [call.method, call.url.pathname, call.body]),
    ).toEqual([
      [
        "POST",
        "/v1/subscriptions/sub_1/upgrade",
        {
          product_id: "prod_2",
          update_behavior: "proration-charge-immediately",
        },
      ],
      [
        "POST",
        "/v1/subscriptions/sub_1/upgrade",
        { product_id: "prod_3", update_behavior: "proration-none" },
      ],
      [
        "POST",
        "/v1/subscriptions/sub_1/cancel",
        { mode: "scheduled", onExecute: "cancel" },
      ],
      ["POST", "/v1/subscriptions/sub_1/cancel", { mode: "immediate" }],
      ["POST", "/v1/subscriptions/sub_1/resume", undefined],
      ["POST", "/v1/refunds", { transaction_id: "tran_1" }],
      ["POST", "/v1/customers/billing", { customer_id: "cust_1" }],
    ]);
  });

  it("does not let an id walk out of its path", async () => {
    const { fetchImpl, calls } = scripted(json({}));
    await createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).resume(
      "sub_1/../../products",
    );
    expect(calls[0]?.url.pathname).toBe(
      "/v1/subscriptions/sub_1%2F..%2F..%2Fproducts/resume",
    );
  });
});

describe("what it reads", () => {
  it("reads a subscription, and null for one Creem does not know", async () => {
    const { fetchImpl, calls } = scripted(
      json(fixture("api-subscription-canceled-refunded")),
      json(
        {
          status: 404,
          error: "Bad Request",
          message: ["Subscription does not exist"],
        },
        404,
      ),
    );
    const backend = createCreemBackend({ apiKey: TEST_KEY, fetchImpl });
    const snapshot = await backend.getSubscription("sub_1");
    expect(snapshot).toMatchObject({
      status: "canceled",
      externalId: "pro-monthly",
    });
    expect(calls[0]?.url.searchParams.get("subscription_id")).toBe("sub_1");
    expect(await backend.getSubscription("sub_gone")).toBeNull();
  });

  it("reads a page of subscriptions and counts what it could not read", async () => {
    const page = JSON.parse(fixture("api-subscription-search")) as {
      items: unknown[];
    };
    const { fetchImpl, calls } = scripted(
      json({
        items: [...page.items, { id: "sub_odd", status: "active" }],
        pagination: { next_page: 2 },
      }),
    );
    const listed = await createCreemBackend({
      apiKey: TEST_KEY,
      fetchImpl,
    }).listSubscriptions(1);
    expect(listed.items).toHaveLength(1);
    expect(listed.skipped).toBe(1);
    expect(listed.nextPage).toBe(2);
    expect(calls[0]?.url.pathname).toBe("/v1/subscriptions/search");
    expect(calls[0]?.url.searchParams.get("page_number")).toBe("1");
  });

  it("finds a product by its key, the active one first", async () => {
    const found = JSON.parse(fixture("api-products-search")) as {
      items: Record<string, unknown>[];
    };
    const product = found.items[0] ?? {};
    const { fetchImpl, calls } = scripted(
      json({
        items: [
          { ...product, id: "prod_old", status: "archived" },
          product,
          { ...product, id: "prod_other", external_id: "something-else" },
        ],
      }),
      json({ items: [] }),
    );
    const backend = createCreemBackend({ apiKey: TEST_KEY, fetchImpl });
    expect((await backend.findProduct("plus-monthly"))?.id).toBe(product.id);
    expect(calls[0]?.url.searchParams.get("external_id")).toBe("plus-monthly");
    expect(await backend.findProduct("plus-monthly")).toBeNull();
  });

  it("reads a checkout, and null for one Creem does not know", async () => {
    const { fetchImpl } = scripted(
      json(fixture("api-checkout-completed")),
      json({}, 404),
    );
    const backend = createCreemBackend({ apiKey: TEST_KEY, fetchImpl });
    expect((await backend.getCheckout("ch_1"))?.subscriptionId).toMatch(
      /^sub_/,
    );
    expect(await backend.getCheckout("ch_gone")).toBeNull();
  });
});

describe("when it fails", () => {
  it("says what Creem said, with its code, and that trying again is no use", async () => {
    const { fetchImpl } = scripted(
      json(
        {
          status: 400,
          code: "subscription_not_active",
          message: [
            "This subscription must be active before it can be modified.",
          ],
        },
        400,
      ),
    );
    const error = await createCreemBackend({ apiKey: TEST_KEY, fetchImpl })
      .changeProduct("sub_1", "prod_2", "charge")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BillingUpstreamError);
    expect(error).toMatchObject({
      retryable: false,
      status: 400,
      code: "subscription_not_active",
    });
    expect((error as Error).message).toContain("must be active");
    // Never the key.
    expect((error as Error).message).not.toContain(TEST_KEY);
  });

  it("retries a read once on a busy or broken server, then gives up", async () => {
    vi.useFakeTimers();
    const first = scripted(
      json({}, 503),
      json(fixture("api-subscription-canceled-refunded")),
    );
    const healed = createCreemBackend({
      apiKey: TEST_KEY,
      fetchImpl: first.fetchImpl,
    }).getSubscription("sub_1");
    await vi.runAllTimersAsync();
    expect((await healed)?.status).toBe("canceled");
    expect(first.calls).toHaveLength(2);

    const second = scripted(json({}, 429), new TypeError("fetch failed"));
    const failed = createCreemBackend({
      apiKey: TEST_KEY,
      fetchImpl: second.fetchImpl,
    })
      .getSubscription("sub_1")
      .catch((caught: unknown) => caught);
    await vi.runAllTimersAsync();
    expect(await failed).toMatchObject({ retryable: true });
    expect(second.calls).toHaveLength(2);
  });

  it("never retries a write: it may have happened", async () => {
    const { fetchImpl, calls } = scripted(json({}, 503), json({}));
    await expect(
      createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).cancel(
        "sub_1",
        "now",
      ),
    ).rejects.toMatchObject({ retryable: true, status: 503 });
    expect(calls).toHaveLength(1);
  });

  it("does not retry a refusal", async () => {
    const { fetchImpl, calls } = scripted(json({ message: "nope" }, 403));
    await expect(
      createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).listSubscriptions(1),
    ).rejects.toMatchObject({ retryable: false, status: 403 });
    expect(calls).toHaveLength(1);
  });

  it("treats an answer it cannot read as a failure, not as data", async () => {
    for (const body of [
      "<html>bad gateway</html>",
      JSON.stringify({ id: "sub_1" }),
      JSON.stringify(null),
    ]) {
      const { fetchImpl } = scripted(json(body));
      await expect(
        createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).getSubscription(
          "sub_1",
        ),
      ).rejects.toBeInstanceOf(BillingUpstreamError);
    }
    const { fetchImpl } = scripted(json({ id: "ch_1" }));
    // A portal answer without its link.
    await expect(
      createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).portalLink("cust_1"),
    ).rejects.toBeInstanceOf(BillingUpstreamError);
  });
});

describe("charging a saved card", () => {
  const request = {
    key: "0190-key",
    customerId: "cust_1",
    productId: "prod_auto",
    amountCents: 1000,
    consentId: null,
  };
  const charge = {
    id: "scc_1",
    object: "saved_card_charge",
    state: "charged",
    consent_id: "consent_1",
    checkout_id: "ch_1",
    amount: 1200,
    decline_category: null,
  };

  it("sends the key, the amount before tax, and the consent once known", async () => {
    const { fetchImpl, calls } = scripted(json(charge, 201), json(charge, 201));
    const backend = createCreemBackend({ apiKey: TEST_KEY, fetchImpl });
    expect(await backend.chargeSavedCard(request)).toEqual({
      charge: {
        id: "scc_1",
        state: "charged",
        consentId: "consent_1",
        checkoutId: "ch_1",
        declineCode: null,
      },
    });
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url.pathname).toBe("/v1/customers/cust_1/charge");
    expect(calls[0]?.headers["Idempotency-Key"]).toBe("0190-key");
    expect(calls[0]?.body).toEqual({
      product_id: "prod_auto",
      currency: "USD",
      amount: 1000,
    });
    await backend.chargeSavedCard({ ...request, consentId: "consent_1" });
    expect(calls[1]?.body).toMatchObject({ consent_id: "consent_1" });
  });

  it("looks up a customer's payments for a product, only those that went through", async () => {
    const { fetchImpl, calls } = scripted(
      json({
        items: [
          { id: "tran_1", status: "paid", amount: 1000 },
          { id: "tran_2", status: "declined", amount: 1000 },
          { id: "tran_3", status: "refunded", amount: 1000 },
        ],
      }),
    );
    expect(
      await createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).listPaymentIds({
        customerId: "cust_1",
        productId: "prod_auto",
        since: new Date("2026-12-25T10:00:00.000Z"),
      }),
    ).toEqual(["tran_1", "tran_3"]);
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.url.pathname).toBe("/v1/transactions/search");
    expect(Object.fromEntries(calls[0]?.url.searchParams ?? [])).toMatchObject({
      customer_id: "cust_1",
      product_id: "prod_auto",
      created_after: "2026-12-25T10:00:00.000Z",
    });
  });

  it("tells a decline and a refusal from an answer that settles nothing", async () => {
    const ask = (answer: Response | Error) =>
      createCreemBackend({
        apiKey: TEST_KEY,
        fetchImpl: scripted(answer).fetchImpl,
      }).chargeSavedCard(request);

    await expect(
      ask(
        json(
          { ...charge, state: "declined", decline_category: "card_declined" },
          402,
        ),
      ),
    ).resolves.toMatchObject({
      charge: { state: "declined", declineCode: "card_declined" },
    });
    await expect(
      ask(json({ ...charge, state: "charging", checkout_id: null }, 202)),
    ).resolves.toMatchObject({
      charge: { state: "charging", checkoutId: null },
    });
    await expect(ask(json({ code: "consent_revoked" }, 422))).resolves.toEqual({
      refused: "consent_revoked",
    });
    // Never repeated by the client itself, whatever went wrong.
    for (const answer of [
      json({ code: "saved_card_charge_busy" }, 503),
      new TypeError("socket closed"),
    ]) {
      const { fetchImpl, calls } = scripted(answer);
      await expect(
        createCreemBackend({ apiKey: TEST_KEY, fetchImpl }).chargeSavedCard(
          request,
        ),
      ).rejects.toMatchObject({ retryable: true });
      expect(calls).toHaveLength(1);
    }
    await expect(
      ask(json({ code: "saved_card_charges_unavailable" }, 403)),
    ).rejects.toMatchObject({
      retryable: false,
      status: 403,
      code: "saved_card_charges_unavailable",
    });
  });
});
