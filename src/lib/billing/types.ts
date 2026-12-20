import type { BillingInterval, PlanId } from "./plans";

/*
 * Billing (subscriptions through Creem): the types shared by the server
 * library, the schema and the UI. Client-safe: no server imports.
 */

/**
 * Whose rows a stored row belongs to: the provider's live store, its test
 * store (a `creem_test_` key), or the in-process fake (`CREEM_MOCK=true`).
 * All three may meet one database (a developer switching keys, e2e), so
 * every row carries its source and each backend reads and writes only its
 * own.
 */
export const BILLING_SOURCES = ["live", "test", "mock"] as const;
export type BillingSource = (typeof BILLING_SOURCES)[number];

/**
 * The provider's subscription statuses, as it spells them. Stored as
 * received; a status this list does not know grants nothing.
 */
export const SUBSCRIPTION_STATUSES = [
  "active",
  "trialing",
  "scheduled_cancel",
  "past_due",
  "unpaid",
  "paused",
  "incomplete",
  "canceled",
] as const;

/**
 * Statuses in which the period in force is paid for: the plan's credits
 * are granted. `scheduled_cancel` is paid until the period ends.
 */
export const PAID_STATUSES: readonly string[] = [
  "active",
  "trialing",
  "scheduled_cancel",
];

/**
 * Statuses in which the subscription exists for the user: it shows as
 * their plan and they cannot buy a second one. Not `incomplete` (a first
 * payment that never finished) and not `canceled`.
 */
export const LIVE_STATUSES: readonly string[] = [
  ...PAID_STATUSES,
  "past_due",
  "unpaid",
  "paused",
];

/** What the billing page knows of the user's subscription. */
export interface BillingSubscriptionView {
  plan: PlanId;
  interval: BillingInterval;
  /**
   * `active`: renews at `periodEnd`. `ending`: cancelled, runs until
   * `periodEnd`. `payment-failed`: the provider is retrying the card.
   * `paused`: on hold at the provider.
   */
  state: "active" | "ending" | "payment-failed" | "paused";
  /** ISO time the paid period ends. */
  periodEnd: string | null;
  /** A change that takes effect when the paid period ends. */
  pending: { plan: PlanId; interval: BillingInterval } | null;
}
