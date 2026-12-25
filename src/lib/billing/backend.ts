import "server-only";
import { env } from "@/env";
import { billingMocked } from "./config";
import { createCreemBackend } from "./creem-backend";
import type {
  CreemCheckout,
  CreemPayment,
  CreemProduct,
  SavedCardCharge,
} from "./creem-schemas";
import { BillingUnavailableError } from "./errors";
import { getMockBackend } from "./mock-backend";
import type { SubscriptionSnapshot } from "./state";

/*
 * The only seam between the app and Creem. Everything in
 * `src/lib/billing/` goes through `getBackend()`, which returns the real
 * client (`creem-backend.ts`) or the in-process fake (`mock-backend.ts`,
 * CREEM_MOCK=true). Every value crossing it has been parsed with zod
 * (`creem-schemas.ts`).
 */

export interface SavedCardRequest {
  key: string;
  customerId: string;
  productId: string;
  /** US cents, before tax. */
  amountCents: number;
  /** Charge only under this permission; null: the customer's current one. */
  consentId: string | null;
}

export type SavedCardAnswer = { charge: SavedCardCharge } | { refused: string };

export interface BillingBackend {
  /** The store's product with this `external_id`; null when there is none. */
  findProduct(externalId: string): Promise<CreemProduct | null>;
  /** A hosted checkout for one product, tied to our user in its metadata. */
  createCheckout(input: {
    productId: string;
    userId: string;
    /** The account's email: Creem files its customers by address. */
    customerEmail: string;
    successUrl: string;
  }): Promise<CreemCheckout>;
  /** Null when Creem does not know the checkout. */
  getCheckout(checkoutId: string): Promise<CreemCheckout | null>;
  /**
   * A payment (Creem's transaction): whether a credit pack was paid and
   * how much of it was refunded. Null when Creem does not know it.
   */
  getPayment(transactionId: string): Promise<CreemPayment | null>;
  /**
   * Charge a customer's saved card for a pack, without them. The same
   * `key` with the same request returns the first charge and never takes
   * money twice, so this one write may be repeated after a timeout.
   * `refused`: turned down before the card was touched. Throws when what
   * happened is not known, or the request itself was wrong.
   */
  chargeSavedCard(input: SavedCardRequest): Promise<SavedCardAnswer>;
  /**
   * The ids of the payments a customer made for a product since then,
   * whatever became of them later.
   */
  listPaymentIds(input: {
    customerId: string;
    productId: string;
    since: Date;
  }): Promise<string[]>;
  /** A charge as it is now; null when Creem does not know it. */
  getSavedCardCharge(chargeId: string): Promise<SavedCardCharge | null>;
  /** Null when Creem does not know the subscription. */
  getSubscription(subscriptionId: string): Promise<SubscriptionSnapshot | null>;
  /**
   * One page of every subscription in the store, with how many items were
   * left out because they could not be read.
   */
  listSubscriptions(page: number): Promise<{
    items: SubscriptionSnapshot[];
    skipped: number;
    nextPage: number | null;
  }>;
  /**
   * Move the subscription to another product. `charge`: now, with the
   * prorated difference charged. `none`: now, with nothing charged or
   * refunded (used only just before a renewal, `reconcile.ts`).
   */
  changeProduct(
    subscriptionId: string,
    productId: string,
    proration: "charge" | "none",
  ): Promise<void>;
  /** `period-end`: runs until the paid period ends. `now`: ends at once. */
  cancel(subscriptionId: string, when: "period-end" | "now"): Promise<void>;
  /** Undo a cancellation that has not taken effect yet. */
  resume(subscriptionId: string): Promise<void>;
  /** A short-lived link to the customer's own portal (card, invoices). */
  portalLink(customerId: string): Promise<string>;
  /**
   * Return a payment in full. Used only for a second subscription a user
   * paid for by accident (`sync.ts`); every other refund is a person's
   * decision, made in the provider's dashboard.
   */
  refund(transactionId: string): Promise<void>;
}

/*
 * Module scope, never `globalThis`: a dev hot reload re-evaluates this
 * module and the error classes the backend throws together, so
 * `instanceof` in freshly loaded code keeps matching.
 */
let cachedCreem: { apiKey: string; backend: BillingBackend } | null = null;

/** The backend for this request; throws when billing is off. */
export function getBackend(): BillingBackend {
  if (billingMocked()) {
    return getMockBackend();
  }
  const apiKey = env.CREEM_API_KEY;
  if (apiKey === undefined) {
    throw new BillingUnavailableError();
  }
  if (cachedCreem?.apiKey !== apiKey) {
    cachedCreem = { apiKey, backend: createCreemBackend({ apiKey }) };
  }
  return cachedCreem.backend;
}
