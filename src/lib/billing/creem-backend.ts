import "server-only";
import { ZodError } from "zod";
import type { BillingBackend } from "./backend";
import {
  parseCheckout,
  parseErrorBody,
  parsePayment,
  parsePortalLink,
  parseProduct,
  parseSavedCardCharge,
  parseSearchPage,
  parseSubscription,
} from "./creem-schemas";
import { BillingUpstreamError } from "./errors";
import {
  CREEM_CHARGE_TIMEOUT_MS,
  CREEM_LIVE_BASE_URL,
  CREEM_READ_RETRIES,
  CREEM_REQUEST_TIMEOUT_MS,
  CREEM_TEST_BASE_URL,
  CREEM_TEST_KEY_PREFIX,
  SWEEP_PAGE_SIZE,
} from "./limits";
import { PLAN_CURRENCY } from "./plans";
import type { SubscriptionSnapshot } from "./state";

/*
 * Creem's REST API over `fetch`: the fourteen calls the app makes, nothing
 * else. Deliberately not the `creem` SDK (it ships an MCP server and its
 * dependencies into the production image for a handful of requests).
 *
 * Reads are retried once on 429, 5xx and connection errors. Writes are
 * never retried: a write that timed out may have happened, and the caller
 * finds out by fetching the subscription again (or, for a saved card's
 * charge, by sending the same key).
 */

interface RequestOptions {
  query?: Record<string, string | number>;
  body?: Record<string, unknown>;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** A 404 is an answer (`MISSING`), not a failure. */
  missingIsAnswer?: boolean;
}

/**
 * Creem said it does not know the thing asked for. Its own value, so a
 * 200 with an empty or unreadable body is never mistaken for it.
 */
const MISSING = Symbol("missing");

function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

const RETRY_DELAY_MS = 300;

/** The statuses of a payment that went through, whatever came after. */
const TOOK_MONEY = [
  "paid",
  "refunded",
  "partialRefund",
  "partially_refunded",
  "chargeback",
  "chargedBack",
];

/** The REST origin the key belongs to: test keys never reach the live API. */
function baseUrlFor(apiKey: string): string {
  return apiKey.startsWith(CREEM_TEST_KEY_PREFIX)
    ? CREEM_TEST_BASE_URL
    : CREEM_LIVE_BASE_URL;
}

/** The body as JSON; null when it is empty or not JSON (a proxy's page). */
async function jsonOf(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** A response that is not a success, as the error callers branch on. */
function failure(what: string, status: number, body: unknown) {
  const { code, message } = parseErrorBody(body);
  return new BillingUpstreamError(
    `${what} answered ${status}${message ? `: ${message}` : ""}`,
    {
      retryable: isRetryableStatus(status),
      status,
      ...(code ? { code } : {}),
    },
  );
}

export function createCreemBackend({
  apiKey,
  fetchImpl = fetch,
}: {
  apiKey: string;
  /** Tests pass their own. */
  fetchImpl?: typeof fetch;
}): BillingBackend {
  const baseUrl = baseUrlFor(apiKey);

  async function send(
    method: "GET" | "POST",
    path: string,
    options: RequestOptions,
  ): Promise<Response> {
    const url = new URL(path, baseUrl);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      url.searchParams.set(key, String(value));
    }
    const body = options.body ? JSON.stringify(options.body) : undefined;
    try {
      return await fetchImpl(url, {
        method,
        headers: {
          "x-api-key": apiKey,
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {}),
          ...options.headers,
        },
        ...(body ? { body } : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(
          options.timeoutMs ?? CREEM_REQUEST_TIMEOUT_MS,
        ),
      });
    } catch (cause) {
      throw new BillingUpstreamError(
        `Creem ${method} ${path} did not answer.`,
        {
          retryable: true,
          cause,
        },
      );
    }
  }

  async function once(
    method: "GET" | "POST",
    path: string,
    options: RequestOptions,
  ): Promise<unknown> {
    const response = await send(method, path, options);
    if (response.status === 404 && options.missingIsAnswer) {
      return MISSING;
    }
    const json = await jsonOf(response);
    if (!response.ok) {
      throw failure(`Creem ${method} ${path}`, response.status, json);
    }
    return json;
  }

  async function read(path: string, options: RequestOptions = {}) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await once("GET", path, options);
      } catch (error) {
        const retry =
          error instanceof BillingUpstreamError &&
          error.retryable &&
          attempt < CREEM_READ_RETRIES;
        if (!retry) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      }
    }
  }

  const write = (path: string, body?: Record<string, unknown>) =>
    once("POST", path, body ? { body } : {});

  /** An answer that is not what the API documents is an upstream failure. */
  function parsed<T>(what: string, parse: () => T): T {
    try {
      return parse();
    } catch (cause) {
      if (cause instanceof ZodError) {
        throw new BillingUpstreamError(`Creem sent an unreadable ${what}.`, {
          retryable: false,
          cause,
        });
      }
      throw cause;
    }
  }

  return {
    async findProduct(externalId) {
      const raw = await read("/v1/products/search", {
        query: { external_id: externalId, page_size: 20 },
      });
      const { items } = parsed("product list", () => parseSearchPage(raw));
      const products = items
        .map((item) => {
          try {
            return parseProduct(item);
          } catch {
            return null;
          }
        })
        .filter((product) => product?.external_id === externalId);
      return (
        products.find((product) => product?.status === "active") ??
        products[0] ??
        null
      );
    },

    async createCheckout({ productId, userId, customerEmail, successUrl }) {
      const raw = await write("/v1/checkouts", {
        product_id: productId,
        success_url: successUrl,
        customer: { email: customerEmail },
        // Copied by Creem onto the subscription: how every later event
        // finds its user. Never an email, never taken from the client.
        metadata: { userId },
      });
      return parsed("checkout", () => parseCheckout(raw));
    },

    async getCheckout(checkoutId) {
      const raw = await read("/v1/checkouts", {
        query: { checkout_id: checkoutId },
        missingIsAnswer: true,
      });
      return raw === MISSING
        ? null
        : parsed("checkout", () => parseCheckout(raw));
    },

    async getPayment(transactionId) {
      const raw = await read("/v1/transactions", {
        query: { transaction_id: transactionId },
        missingIsAnswer: true,
      });
      return raw === MISSING
        ? null
        : parsed("transaction", () => parsePayment(raw));
    },

    async chargeSavedCard({
      key,
      customerId,
      productId,
      amountCents,
      consentId,
    }) {
      const path = `/v1/customers/${encodeURIComponent(customerId)}/charge`;
      const response = await send("POST", path, {
        headers: { "Idempotency-Key": key },
        timeoutMs: CREEM_CHARGE_TIMEOUT_MS,
        body: {
          product_id: productId,
          currency: PLAN_CURRENCY,
          amount: amountCents,
          ...(consentId ? { consent_id: consentId } : {}),
        },
      });
      const json = await jsonOf(response);
      // 402 is a charge that was declined: an answer, with its reason.
      if (response.ok || response.status === 402) {
        return {
          charge: parsed("saved card charge", () => parseSavedCardCharge(json)),
        };
      }
      const { code } = parseErrorBody(json);
      if (response.status === 422) {
        return { refused: code ?? "refused" };
      }
      throw failure(`Creem POST ${path}`, response.status, json);
    },

    async listPaymentIds({ customerId, productId, since }) {
      const raw = await read("/v1/transactions/search", {
        query: {
          customer_id: customerId,
          product_id: productId,
          created_after: since.toISOString(),
          page_size: 50,
        },
      });
      const { items } = parsed("transaction list", () => parseSearchPage(raw));
      return items
        .map((item) => parsed("transaction", () => parsePayment(item)))
        .filter((payment) => TOOK_MONEY.includes(payment.status))
        .map((payment) => payment.id);
    },

    async getSavedCardCharge(chargeId) {
      const raw = await read(
        `/v1/saved-card-charges/${encodeURIComponent(chargeId)}`,
        { missingIsAnswer: true },
      );
      return raw === MISSING
        ? null
        : parsed("saved card charge", () => parseSavedCardCharge(raw));
    },

    async getSubscription(subscriptionId) {
      const raw = await read("/v1/subscriptions", {
        query: { subscription_id: subscriptionId },
        missingIsAnswer: true,
      });
      return raw === MISSING
        ? null
        : parsed("subscription", () => parseSubscription(raw));
    },

    async listSubscriptions(page) {
      const raw = await read("/v1/subscriptions/search", {
        query: { page_number: page, page_size: SWEEP_PAGE_SIZE },
      });
      const { items, nextPage } = parsed("subscription list", () =>
        parseSearchPage(raw),
      );
      const snapshots: SubscriptionSnapshot[] = [];
      let skipped = 0;
      for (const item of items) {
        try {
          snapshots.push(parseSubscription(item));
        } catch {
          // Not one of ours to understand (a one-off product's, say).
          skipped += 1;
        }
      }
      return { items: snapshots, skipped, nextPage };
    },

    async changeProduct(subscriptionId, productId, proration) {
      await write(
        `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/upgrade`,
        {
          product_id: productId,
          update_behavior:
            proration === "charge"
              ? "proration-charge-immediately"
              : "proration-none",
        },
      );
    },

    async cancel(subscriptionId, when) {
      await write(
        `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        when === "now"
          ? { mode: "immediate" }
          : { mode: "scheduled", onExecute: "cancel" },
      );
    },

    async resume(subscriptionId) {
      await write(
        `/v1/subscriptions/${encodeURIComponent(subscriptionId)}/resume`,
      );
    },

    async portalLink(customerId) {
      const raw = await write("/v1/customers/billing", {
        customer_id: customerId,
      });
      return parsed("portal link", () => parsePortalLink(raw));
    },

    async refund(transactionId) {
      await write("/v1/refunds", { transaction_id: transactionId });
    },
  };
}
