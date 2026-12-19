import { z } from "zod";
import type { SubscriptionSnapshot } from "./state";

/*
 * Everything Creem sends, parsed before use: REST answers and webhook
 * bodies. Tolerant on purpose (unknown keys are dropped, optional things
 * may be missing or null), strict on what decisions are made from. The
 * shapes were taken from the live test API and its webhook deliveries
 * (`test-fixtures/creem/`); `integration/creem-live.test.ts` is the
 * tripwire for drift.
 */

/** An ISO string or epoch milliseconds (transactions use the latter). */
const instant = z
  .union([z.string().min(1), z.number()])
  .transform((value, ctx) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Not a point in time." });
      return z.NEVER;
    }
    return date;
  });

const metadata = z.record(z.string(), z.unknown()).nullish();

const productSchema = z.object({
  id: z.string().min(1),
  price: z.number(),
  currency: z.string(),
  billing_type: z.string(),
  billing_period: z.string(),
  status: z.string().optional(),
  external_id: z.string().nullish(),
});
export type CreemProduct = z.infer<typeof productSchema>;

const idOrObject = z.union([
  z.string().min(1),
  z.object({ id: z.string().min(1) }),
]);

function idOf(value: string | { id: string }): string {
  return typeof value === "string" ? value : value.id;
}

const transactionSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  period_start: instant.nullish(),
});

const subscriptionSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  // Expanded wherever a subscription is the answer (get, search, the
  // `subscription.*` webhooks); the plan comes from its `external_id`.
  product: productSchema,
  customer: idOrObject,
  current_period_start_date: instant,
  current_period_end_date: instant,
  canceled_at: instant.nullish(),
  metadata,
  last_transaction: transactionSchema.nullish(),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `metadata.userId`, when it is one of our user ids. */
function userIdOf(value: z.infer<typeof metadata>): string | null {
  const userId = value?.userId;
  return typeof userId === "string" && UUID.test(userId)
    ? userId.toLowerCase()
    : null;
}

/** A subscription from Creem as the app reasons about it. */
export function parseSubscription(raw: unknown): SubscriptionSnapshot {
  const data = subscriptionSchema.parse(raw);
  return {
    id: data.id,
    status: data.status,
    productId: data.product.id,
    externalId: data.product.external_id ?? null,
    customerId: idOf(data.customer),
    userId: userIdOf(data.metadata),
    currentPeriodStart: data.current_period_start_date,
    currentPeriodEnd: data.current_period_end_date,
    canceledAt: data.canceled_at ?? null,
    lastTransaction: data.last_transaction
      ? {
          id: data.last_transaction.id,
          status: data.last_transaction.status,
          periodStart: data.last_transaction.period_start ?? null,
        }
      : null,
  };
}

const searchSchema = z.object({
  items: z.array(z.unknown()),
  pagination: z
    .object({ next_page: z.number().int().positive().nullish() })
    .optional(),
});

/** One page of a search: the raw items and the next page, if any. */
export function parseSearchPage(raw: unknown): {
  items: unknown[];
  nextPage: number | null;
} {
  const data = searchSchema.parse(raw);
  return { items: data.items, nextPage: data.pagination?.next_page ?? null };
}

export function parseProduct(raw: unknown): CreemProduct {
  return productSchema.parse(raw);
}

const checkoutSchema = z.object({
  id: z.string().min(1),
  status: z.string().optional(),
  checkout_url: z.string().optional(),
  metadata,
  subscription: idOrObject.nullish(),
});

export interface CreemCheckout {
  id: string;
  /** Only on the answer to creating one. */
  url: string | null;
  /** `metadata.userId`: who the checkout was made for. */
  userId: string | null;
  /** Set once the payment went through. */
  subscriptionId: string | null;
}

export function parseCheckout(raw: unknown): CreemCheckout {
  const data = checkoutSchema.parse(raw);
  return {
    id: data.id,
    url: data.checkout_url ?? null,
    userId: userIdOf(data.metadata),
    subscriptionId: data.subscription ? idOf(data.subscription) : null,
  };
}

const portalSchema = z.object({ customer_portal_link: z.string().min(1) });

export function parsePortalLink(raw: unknown): string {
  return portalSchema.parse(raw).customer_portal_link;
}

const errorSchema = z.object({
  code: z.string().optional(),
  message: z.union([z.string(), z.array(z.string())]).optional(),
});

/** Creem's error body, for the logs: its code and its message. */
export function parseErrorBody(raw: unknown): {
  code: string | undefined;
  message: string;
} {
  const parsed = errorSchema.safeParse(raw);
  if (!parsed.success) {
    return { code: undefined, message: "" };
  }
  const { code, message } = parsed.data;
  return {
    code,
    message: Array.isArray(message) ? message.join("; ") : (message ?? ""),
  };
}

/*
 * Webhooks. Only the envelope and the one id that says which subscription
 * an event is about are read: what the subscription looks like is fetched
 * fresh when the event is worked on (`sync.ts`), because deliveries arrive
 * out of order and more than once.
 */

const envelopeSchema = z.object({
  id: z.string().min(1),
  eventType: z.string().min(1),
  object: z.record(z.string(), z.unknown()),
});

const nested = z.object({
  subscription: idOrObject.nullish(),
  transaction: z.object({ subscription: idOrObject.nullish() }).nullish(),
});

export interface WebhookEvent {
  id: string;
  type: string;
  /** The subscription the event is about; null when it has none. */
  subscriptionId: string | null;
}

/** Throws a `ZodError` for a body that is not a Creem event. */
export function parseWebhookEvent(raw: unknown): WebhookEvent {
  const envelope = envelopeSchema.parse(raw);
  return {
    id: envelope.id,
    type: envelope.eventType,
    subscriptionId: subscriptionIdOf(envelope.eventType, envelope.object),
  };
}

function subscriptionIdOf(
  type: string,
  object: Record<string, unknown>,
): string | null {
  if (type.startsWith("subscription.")) {
    return typeof object.id === "string" && object.id ? object.id : null;
  }
  // `checkout.completed`, `refund.created`, `dispute.created`: the
  // subscription sits on the object, or on its transaction.
  const parsed = nested.safeParse(object);
  if (!parsed.success) {
    return null;
  }
  const direct = parsed.data.subscription;
  if (direct) {
    return idOf(direct);
  }
  const viaTransaction = parsed.data.transaction?.subscription;
  return viaTransaction ? idOf(viaTransaction) : null;
}
