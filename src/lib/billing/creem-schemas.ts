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
  // Undocumented on an answer; read when it is there.
  top_ups_enabled: z.boolean().optional(),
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
  amount_paid: z.number().nullish(),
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
          amountPaidCents: data.last_transaction.amount_paid ?? null,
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

const orderSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  type: z.string().optional(),
  transaction: idOrObject.nullish(),
});

const checkoutSchema = z.object({
  id: z.string().min(1),
  status: z.string().optional(),
  checkout_url: z.string().optional(),
  metadata,
  subscription: idOrObject.nullish(),
  customer: idOrObject.nullish(),
  // Expanded on a fetched checkout (an id on the answer to creating one).
  product: z.union([z.string().min(1), productSchema]).nullish(),
  units: z.number().int().positive().nullish(),
  order: orderSchema.nullish(),
});

export interface CreemCheckout {
  id: string;
  /** Only on the answer to creating one. */
  url: string | null;
  /** `metadata.userId`: who the checkout was made for. */
  userId: string | null;
  /** Who paid, at the provider; null before, or when it does not say. */
  customerId: string | null;
  /** Set once the payment went through. */
  subscriptionId: string | null;
  /** `completed` once paid; `pending` before. */
  status: string | null;
  /** The product's `external_id`, when the product came expanded. */
  productExternalId: string | null;
  /** How many of the product were bought (1 unless the buyer changed it). */
  units: number;
  /** The order, once there is one: `paid` with the payment's transaction. */
  order: { id: string; status: string; transactionId: string | null } | null;
}

export function parseCheckout(raw: unknown): CreemCheckout {
  const data = checkoutSchema.parse(raw);
  return {
    id: data.id,
    url: data.checkout_url ?? null,
    userId: userIdOf(data.metadata),
    customerId: data.customer ? idOf(data.customer) : null,
    subscriptionId: data.subscription ? idOf(data.subscription) : null,
    status: data.status ?? null,
    productExternalId:
      data.product && typeof data.product === "object"
        ? (data.product.external_id ?? null)
        : null,
    units: data.units ?? 1,
    order: data.order
      ? {
          id: data.order.id,
          status: data.order.status,
          transactionId: data.order.transaction
            ? idOf(data.order.transaction)
            : null,
        }
      : null,
  };
}

const paymentSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  amount_paid: z.number().int().nonnegative().nullish(),
  amount: z.number().int().nonnegative().nullish(),
  refunded_amount: z.number().int().nonnegative().nullish(),
  order: idOrObject.nullish(),
});

/** A payment (Creem's transaction), as a credit pack is judged by it. */
export interface CreemPayment {
  id: string;
  /** `paid`, `refunded`, `partially_refunded`, `declined`, ... */
  status: string;
  /** Cents the customer paid, tax included. */
  amountPaidCents: number;
  /** Cents given back so far. */
  refundedCents: number;
  orderId: string | null;
}

export function parsePayment(raw: unknown): CreemPayment {
  const data = paymentSchema.parse(raw);
  return {
    id: data.id,
    status: data.status,
    amountPaidCents: data.amount_paid ?? data.amount ?? 0,
    refundedCents: data.refunded_amount ?? 0,
    orderId: data.order ? idOf(data.order) : null,
  };
}

const savedCardChargeSchema = z.object({
  id: z.string().min(1),
  state: z.string().min(1),
  consent_id: z.string().nullish(),
  checkout_id: z.string().nullish(),
  decline_category: z.string().nullish(),
});

/** A charge on a saved card, as the provider has it now. */
export interface SavedCardCharge {
  id: string;
  /** `charged`, `declined`, `expired`, or a state it still moves on from. */
  state: string;
  /** The permission it was charged under. */
  consentId: string | null;
  /** The checkout the provider made for it: how the pack is granted. */
  checkoutId: string | null;
  /** Why no money was taken. */
  declineCode: string | null;
}

export function parseSavedCardCharge(raw: unknown): SavedCardCharge {
  const data = savedCardChargeSchema.parse(raw);
  return {
    id: data.id,
    state: data.state,
    consentId: data.consent_id ?? null,
    checkoutId: data.checkout_id ?? null,
    declineCode: data.decline_category ?? null,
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
  transaction: z
    .object({
      id: z.string().nullish(),
      subscription: idOrObject.nullish(),
    })
    .nullish(),
});

export interface WebhookEvent {
  id: string;
  type: string;
  /** The subscription the event is about; null when it has none. */
  subscriptionId: string | null;
  /**
   * The checkout an event without a subscription is about (a credit
   * pack's `checkout.completed` or `refund.created`); null otherwise.
   */
  checkoutId: string | null;
  /** The payment a refund or dispute is about; null for other events. */
  transactionId: string | null;
}

/** Throws a `ZodError` for a body that is not a Creem event. */
export function parseWebhookEvent(raw: unknown): WebhookEvent {
  const envelope = envelopeSchema.parse(raw);
  const subscriptionId = subscriptionIdOf(envelope.eventType, envelope.object);
  return {
    id: envelope.id,
    type: envelope.eventType,
    subscriptionId,
    checkoutId:
      subscriptionId === null
        ? checkoutIdOf(envelope.eventType, envelope.object)
        : null,
    transactionId:
      envelope.eventType === "refund.created" ||
      envelope.eventType === "dispute.created"
        ? (nested.safeParse(envelope.object).data?.transaction?.id ?? null)
        : null,
  };
}

const withCheckout = z.object({ checkout: idOrObject.nullish() });

/**
 * `checkout.completed`: the object is the checkout. `refund.created`,
 * `dispute.created`: the checkout sits on the object.
 */
function checkoutIdOf(
  type: string,
  object: Record<string, unknown>,
): string | null {
  if (type.startsWith("subscription.")) {
    return null;
  }
  if (type === "checkout.completed") {
    return typeof object.id === "string" && object.id ? object.id : null;
  }
  const parsed = withCheckout.safeParse(object);
  return parsed.success && parsed.data.checkout
    ? idOf(parsed.data.checkout)
    : null;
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
