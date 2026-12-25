import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { TOP_UP_OFF_REASONS } from "../../lib/billing/auto-top-up";
import { BILLING_INTERVALS, PLAN_IDS } from "../../lib/billing/plans";
import { BILLING_SOURCES, LIVE_STATUSES } from "../../lib/billing/types";
import { primaryId, timestamps, timestamptz } from "../columns";
import { user } from "./auth";

/*
 * Billing (`src/lib/billing/`, AGENTS.md "Billing"): paid plans through
 * Creem.
 *
 * - `billing_subscription`: our copy of a subscription at the provider,
 *   only ever written from a snapshot fetched from it (`sync.ts`).
 * - `billing_allowance`: one row per month of a paid period, the unit a
 *   plan's credits are granted and expired in (`allowance.ts`).
 * - `billing_event`: the webhook inbox (`events.ts`).
 * - `credit_pack_order`: a credit pack checkout and, once paid, its order
 *   (`packs-store.ts`).
 * - `auto_top_up`: a user's standing order for packs, and
 *   `auto_top_up_charge`: each time their card was asked for one
 *   (`auto-top-up-store.ts`).
 *
 * Every row carries `source` (live store, test store, mock): each backend
 * reads and writes only its own.
 */

const quoted = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

/**
 * A subscription at the provider, as last fetched. The provider is the
 * truth; this row is what the app decides from between fetches, so a
 * provider outage never blocks a paying user and a webhook that never
 * arrives cannot grant credits forever (credits follow the stored paid
 * period, which ends by itself).
 */
export const billingSubscription = pgTable(
  "billing_subscription",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    /** The provider's id (`sub_...`). */
    subscriptionId: text().notNull(),
    /** The provider's customer (`cust_...`): the portal link is made for it. */
    customerId: text().notNull(),
    /** The provider's product the subscription is on now. */
    productId: text().notNull(),
    plan: text({ enum: PLAN_IDS }).notNull(),
    interval: text({ enum: BILLING_INTERVALS }).notNull(),
    /** The provider's status, as it spells it (`types.ts`). */
    status: text().notNull(),
    /** The paid period in force. */
    currentPeriodStart: timestamptz().notNull(),
    currentPeriodEnd: timestamptz().notNull(),
    canceledAt: timestamptz(),
    /**
     * The start of a period whose payment was refunded in full: no credits
     * are granted in it any more. Compared with `currentPeriodStart`, so a
     * later period clears it by itself.
     */
    refundedPeriodStart: timestamptz(),
    /**
     * Credits used ahead of time in a month that a new period cut short
     * (monthly → yearly restarts the period and refunds the unused time):
     * taken off the next month's grant, then reset.
     */
    carryMicros: bigint({ mode: "number" }).notNull().default(0),
    /**
     * A change the user asked for that waits for the period's end (a lower
     * plan, yearly → monthly). Sent to the provider just before the
     * renewal (`reconcile.ts`).
     */
    pendingPlan: text({ enum: PLAN_IDS }),
    pendingInterval: text({ enum: BILLING_INTERVALS }),
    /**
     * When this subscription's credits next need attention (a month ends,
     * the next one starts); null when nothing is due. Balance reads and
     * the scheduler settle rows whose time has come.
     */
    allowanceDueAt: timestamptz(),
    /** Database time the row was last written from a provider snapshot. */
    syncedAt: timestamptz().notNull().defaultNow(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("billing_subscription_source_subscription_id_key").on(
      table.source,
      table.subscriptionId,
    ),
    // One subscription per user: the database refuses a second live one.
    uniqueIndex("billing_subscription_live_user_key")
      .on(table.source, table.userId)
      .where(sql`${table.status} in (${quoted(LIVE_STATUSES)})`),
    index("billing_subscription_user_id_idx").on(table.userId),
    // The scheduler's due rows.
    index("billing_subscription_allowance_due_idx")
      .on(table.allowanceDueAt)
      .where(sql`${table.allowanceDueAt} is not null`),
    check(
      "billing_subscription_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check(
      "billing_subscription_plan_check",
      sql`${table.plan} in (${quoted(PLAN_IDS)})`,
    ),
    check(
      "billing_subscription_interval_check",
      sql`${table.interval} in (${quoted(BILLING_INTERVALS)})`,
    ),
    check(
      "billing_subscription_period_check",
      sql`${table.currentPeriodEnd} > ${table.currentPeriodStart}`,
    ),
    check("billing_subscription_carry_check", sql`${table.carryMicros} >= 0`),
    check(
      "billing_subscription_pending_check",
      sql`(${table.pendingPlan} is null) = (${table.pendingInterval} is null)`,
    ),
  ],
);

/**
 * One month of a paid period: the unit a plan's credits are granted in.
 * A monthly subscription has one per period, a yearly one twelve.
 *
 * The credits themselves are `credit_grant` rows that point here (kinds
 * `subscription`, `subscription_topup`, `subscription_expiry`); this row
 * is their bookkeeping. `granted_micros` is the sum of the first two.
 * What is left of it when the month ends is taken back by one expiry row,
 * so a plan's credits never roll over.
 *
 * To know what is left without attributing every charge to a grant, the
 * first grant records the user's balance and total usage at that moment:
 * usage since then is drawn from this month's credits first.
 */
export const billingAllowance = pgTable(
  "billing_allowance",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subscriptionId: uuid()
      .notNull()
      .references(() => billingSubscription.id, { onDelete: "cascade" }),
    /** `current_period_start` of the paid period this month belongs to. */
    cycleStart: timestamptz().notNull(),
    periodStart: timestamptz().notNull(),
    periodEnd: timestamptz().notNull(),
    /** The highest plan granted for in this month. */
    plan: text({ enum: PLAN_IDS }).notNull(),
    /** That plan's monthly credits. An upgrade raises it and tops up. */
    rateMicros: bigint({ mode: "number" }).notNull(),
    /** Credits granted for this month so far (grant plus top-ups). */
    grantedMicros: bigint({ mode: "number" }).notNull(),
    /** The user's balance just before the first grant; negative: a debt. */
    baseMicros: bigint({ mode: "number" }).notNull(),
    /** The user's total credits used at that same moment. */
    usedBeforeMicros: bigint({ mode: "number" }).notNull(),
    /**
     * The term this month was sold on. The subscription's own changes
     * with a later plan change; null on months granted before it was
     * recorded (the figures use the subscription's then).
     */
    interval: text({ enum: BILLING_INTERVALS }),
    /**
     * What this month is worth in recurring revenue, in US cents: the
     * plan's list price for a month (a yearly price over twelve), frozen
     * when the month is granted and raised with the plan by an upgrade,
     * so a later price change never rewrites history. The admin revenue
     * figures read it (`src/lib/admin/revenue.ts`); null on months
     * granted before it existed (the figures use the list price then).
     */
    mrrCents: integer(),
    /**
     * The month's first upgrade: when, and the plan and MRR before it, so
     * the figures count the month at the earlier price until then (a
     * second upgrade in the same month moves only `plan` and `mrrCents`).
     */
    upgradedAt: timestamptz(),
    upgradedFromPlan: text({ enum: PLAN_IDS }),
    upgradedFromMrrCents: integer(),
    /** Set once the month is over and its remainder taken back. */
    settledAt: timestamptz(),
    /** What was taken back (0 when everything was used). */
    expiredMicros: bigint({ mode: "number" }),
    ...timestamps(),
  },
  (table) => [
    // The database refuses a second grant for the same month.
    uniqueIndex("billing_allowance_subscription_period_key").on(
      table.subscriptionId,
      table.periodStart,
    ),
    // A user's open month (the credit meter's window, the settle pass).
    index("billing_allowance_user_open_idx")
      .on(table.userId, table.periodStart)
      .where(sql`${table.settledAt} is null`),
    // Who was paying when (the admin revenue figures).
    index("billing_allowance_user_period_idx").on(
      table.userId,
      table.periodStart,
    ),
    check(
      "billing_allowance_period_check",
      sql`${table.periodEnd} > ${table.periodStart}`,
    ),
    check(
      "billing_allowance_amounts_check",
      sql`${table.rateMicros} >= 0 and ${table.grantedMicros} >= 0 and ${table.usedBeforeMicros} >= 0`,
    ),
    check(
      "billing_allowance_settled_check",
      sql`(${table.settledAt} is null) = (${table.expiredMicros} is null)`,
    ),
    check(
      "billing_allowance_mrr_check",
      sql`${table.mrrCents} is null or ${table.mrrCents} >= 0`,
    ),
    check(
      "billing_allowance_interval_check",
      sql`${table.interval} is null or ${table.interval} in (${quoted(BILLING_INTERVALS)})`,
    ),
    check(
      "billing_allowance_upgrade_check",
      sql`(${table.upgradedAt} is null) = (${table.upgradedFromPlan} is null) and (${table.upgradedFromMrrCents} is null or ${table.upgradedFromMrrCents} >= 0)`,
    ),
    check(
      "billing_allowance_expired_check",
      sql`${table.expiredMicros} is null or (${table.expiredMicros} >= 0 and ${table.expiredMicros} <= ${table.grantedMicros})`,
    ),
  ],
);

const BILLING_EVENT_STATUSES = [
  "pending",
  "processed",
  "ignored",
  "failed",
] as const;

/**
 * The webhook inbox. A delivery is verified, stored here and answered;
 * working on it comes after, and again from the scheduler until it
 * succeeds (`events.ts`). The unique key makes a redelivery a no-op.
 *
 * Only what is needed to act is kept: which event, about which
 * subscription. The payload (names, emails, amounts) is not stored: the
 * subscription is fetched fresh when the event is worked on, and the
 * provider's dashboard keeps every delivery.
 */
export const billingEvent = pgTable(
  "billing_event",
  {
    id: primaryId(),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    /** The provider's id (`evt_...`); retries of a delivery keep it. */
    eventId: text().notNull(),
    /** `subscription.paid`, `refund.created`, ... */
    type: text().notNull(),
    /** The subscription the event is about; null: none. */
    subscriptionId: text(),
    /**
     * The checkout a credit pack event is about (`checkout.completed`,
     * `refund.created` of a one-time order); null for subscription events.
     * An event about neither is stored `ignored`.
     */
    checkoutId: text(),
    /** The payment a refund or dispute is about; null for other events. */
    transactionId: text(),
    status: text({ enum: BILLING_EVENT_STATUSES }).notNull().default("pending"),
    attempts: integer().notNull().default(0),
    /** While in the future, nobody else works on the event. */
    nextAttemptAt: timestamptz().notNull().defaultNow(),
    /** What happened, or the last failure. Never shown to users. */
    outcome: text(),
    receivedAt: timestamptz().notNull().defaultNow(),
    processedAt: timestamptz(),
  },
  (table) => [
    uniqueIndex("billing_event_source_event_id_key").on(
      table.source,
      table.eventId,
    ),
    // The scheduler's due events.
    index("billing_event_pending_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'pending'`),
    // The retention sweep.
    index("billing_event_received_at_idx").on(table.receivedAt),
    check(
      "billing_event_status_check",
      sql`${table.status} in (${quoted(BILLING_EVENT_STATUSES)})`,
    ),
    check("billing_event_attempts_check", sql`${table.attempts} >= 0`),
  ],
);

/**
 * A user's auto top-up: buy `pack` when the balance is below
 * `threshold_micros`, up to `monthly_limit_cents` a calendar month (UTC).
 * Off until they pay for the first pack at a checkout, which saves their
 * card at the provider; no card detail is ever here.
 */
export const autoTopUp = pgTable(
  "auto_top_up",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    enabled: boolean().notNull(),
    /** Why it is off; null while on. */
    offReason: text({ enum: TOP_UP_OFF_REASONS }),
    /** What they agreed to: this pack, at this price, for these credits. */
    pack: text().notNull(),
    priceCents: integer().notNull(),
    creditMicros: bigint({ mode: "number" }).notNull(),
    thresholdMicros: bigint({ mode: "number" }).notNull(),
    /** Tax included. Automatic purchases only. */
    monthlyLimitCents: integer().notNull(),
    /**
     * The provider's customer whose saved card is charged, from the
     * checkout that saved it; null: no card to charge, so a checkout is
     * needed to turn it on.
     */
    customerId: text(),
    /**
     * New each time a card is saved, and copied onto every purchase made
     * with it: the provider keeps one customer when the card changes, so
     * this is what tells an old card's purchase from the new one's.
     */
    cardKey: uuid(),
    /**
     * The permission the provider charged under last. Sent with later
     * charges, so a card someone else saved for the same customer is
     * refused, never charged.
     */
    consentId: text(),
    /** The last payment before and after tax: the rate to expect. */
    lastPriceCents: integer().notNull().default(0),
    lastPaidCents: integer().notNull().default(0),
    /** Not looked at before this; null: at any time. */
    holdUntil: timestamptz(),
    /** When to email that it was switched off; null: nothing to say. */
    noticeDueAt: timestamptz(),
    /** When it was last switched on or off. */
    switchedAt: timestamptz().notNull().defaultNow(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("auto_top_up_source_user_id_key").on(
      table.source,
      table.userId,
    ),
    // The provider holds one card per customer: one user charges it.
    uniqueIndex("auto_top_up_source_customer_id_key").on(
      table.source,
      table.customerId,
    ),
    index("auto_top_up_user_id_idx").on(table.userId),
    index("auto_top_up_notice_due_idx")
      .on(table.noticeDueAt)
      .where(sql`${table.noticeDueAt} is not null`),
    check(
      "auto_top_up_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check(
      "auto_top_up_off_reason_check",
      sql`${table.offReason} in (${quoted(TOP_UP_OFF_REASONS)}) and not ${table.enabled} or ${table.offReason} is null and ${table.enabled}`,
    ),
    check(
      "auto_top_up_card_check",
      sql`(not ${table.enabled} or ${table.customerId} is not null) and (${table.customerId} is null) = (${table.cardKey} is null)`,
    ),
    check(
      "auto_top_up_amounts_check",
      sql`${table.priceCents} > 0 and ${table.creditMicros} > 0 and ${table.thresholdMicros} > 0 and ${table.monthlyLimitCents} >= ${table.priceCents}`,
    ),
  ],
);

const TOP_UP_CHARGE_STATUSES = ["open", "paid", "failed", "unknown"] as const;

/**
 * One automatic purchase, written before the provider is asked. Its id is
 * the idempotency key, and the columns that make up the request never
 * change, so asking again after a timeout is the same request and can
 * never charge twice. While one is `open` the user has no other (a partial
 * unique index), on any server.
 */
export const autoTopUpCharge = pgTable(
  "auto_top_up_charge",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    /** The card it was asked of (`auto_top_up.card_key`). */
    cardKey: uuid().notNull(),
    // The request, frozen.
    customerId: text().notNull(),
    productId: text().notNull(),
    consentId: text(),
    pack: text().notNull(),
    priceCents: integer().notNull(),
    creditMicros: bigint({ mode: "number" }).notNull(),
    /** What it should come to with tax; counts against the month's limit. */
    expectedCents: integer().notNull(),
    /**
     * `open`: asked for, not settled. `paid`: the credits are granted.
     * `failed`: no money was taken. `unknown`: the provider never said; it
     * counts against the month, and a payment heard of later still grants.
     */
    status: text({ enum: TOP_UP_CHARGE_STATUSES }).notNull().default("open"),
    /** How often the provider was asked to charge (with the same key). */
    sends: integer().notNull().default(1),
    /** The provider's charge and its checkout, once it said. */
    chargeId: text(),
    checkoutId: text(),
    /** What was taken, tax included. */
    paidCents: integer(),
    /** The provider's code when no money was taken. Never shown to users. */
    failure: text(),
    /** When to ask about it again; null once settled. */
    nextCheckAt: timestamptz(),
    settledAt: timestamptz(),
    /** When to email the receipt of it; null: nothing to say. */
    noticeDueAt: timestamptz(),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("auto_top_up_charge_open_key")
      .on(table.source, table.userId)
      .where(sql`${table.status} = 'open'`),
    // The month's total.
    index("auto_top_up_charge_user_settled_idx").on(
      table.userId,
      table.settledAt,
    ),
    // Whose a checkout without our metadata is.
    index("auto_top_up_charge_customer_idx").on(table.customerId),
    index("auto_top_up_charge_next_check_idx")
      .on(table.nextCheckAt)
      .where(sql`${table.nextCheckAt} is not null`),
    index("auto_top_up_charge_notice_due_idx")
      .on(table.noticeDueAt)
      .where(sql`${table.noticeDueAt} is not null`),
    check(
      "auto_top_up_charge_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check(
      "auto_top_up_charge_status_check",
      sql`${table.status} in (${quoted(TOP_UP_CHARGE_STATUSES)})`,
    ),
    check(
      "auto_top_up_charge_settled_check",
      sql`(${table.status} = 'open') = (${table.settledAt} is null) and (${table.status} = 'open') = (${table.nextCheckAt} is not null) and (${table.status} = 'paid') = (${table.paidCents} is not null)`,
    ),
    check(
      "auto_top_up_charge_amounts_check",
      sql`${table.priceCents} > 0 and ${table.creditMicros} > 0 and ${table.expectedCents} >= ${table.priceCents} and ${table.sends} > 0`,
    ),
  ],
);

const PACK_ORDER_STATUSES = ["pending", "paid", "abandoned"] as const;

/**
 * A credit pack bought by a subscriber: written when the checkout is made
 * (so a payment whose webhook is lost and whose buyer never returns is
 * still found, `checkDuePackOrders`), and moved on only from what the
 * provider says when asked (the checkout, then its transaction). The
 * credits are `credit_grant` rows that point here: one `credit_pack` once
 * paid, and `credit_pack_refund` rows (negative) for what a refund took
 * back, never more in total than was granted.
 */
export const creditPackOrder = pgTable(
  "credit_pack_order",
  {
    id: primaryId(),
    userId: uuid()
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text({ enum: BILLING_SOURCES }).notNull(),
    /** The provider's checkout (`ch_...`): how every later event finds it. */
    checkoutId: text().notNull(),
    /**
     * What was sold (a pack id, `packs.ts`), as the code had it when the
     * checkout was made. Not constrained to today's packs: a retired one
     * (`LEGACY_PACKS`) still has orders.
     */
    pack: text().notNull(),
    /** Micro-credits the pack adds, frozen at the checkout. */
    creditMicros: bigint({ mode: "number" }).notNull(),
    /**
     * The list price of what was paid for (the pack's price times the
     * units), in US cents before tax; set with `paid`. The admin revenue
     * figures read it; null on orders paid before it existed.
     */
    priceCents: integer(),
    /**
     * `pending`: not paid yet (as far as we know). `paid`: granted.
     * `abandoned`: never paid within `PACK_CHECKOUT_WATCH_MS`; a payment
     * that shows up later anyway (a webhook) still grants.
     */
    status: text({ enum: PACK_ORDER_STATUSES }).notNull().default("pending"),
    /** The provider's order and payment, once paid. */
    orderId: text(),
    transactionId: text(),
    paidAt: timestamptz(),
    /** When the scheduler next asks the provider about it; null: never. */
    nextCheckAt: timestamptz(),
    /** How many times the scheduler asked (its backoff). */
    checks: integer().notNull().default(0),
    /**
     * When the daily sweep last read the payment for refunds; null: never.
     * The sweep reads the least recently checked first, so every paid
     * pack in the window is read again in turn, however many there are.
     */
    refundCheckedAt: timestamptz(),
    /**
     * Set on the checkout that turns auto top-up on: what the user chose,
     * put in force when it is paid. Null on every other order.
     */
    topUpThresholdMicros: bigint({ mode: "number" }),
    topUpMonthlyLimitCents: integer(),
    /** The automatic purchase this order is; null: bought at a checkout. */
    autoChargeId: uuid().references(() => autoTopUpCharge.id, {
      onDelete: "set null",
    }),
    ...timestamps(),
  },
  (table) => [
    uniqueIndex("credit_pack_order_source_checkout_id_key").on(
      table.source,
      table.checkoutId,
    ),
    index("credit_pack_order_user_id_idx").on(table.userId),
    // One order per automatic purchase.
    uniqueIndex("credit_pack_order_auto_charge_id_key").on(table.autoChargeId),
    // The scheduler's due rows.
    index("credit_pack_order_next_check_idx")
      .on(table.nextCheckAt)
      .where(sql`${table.nextCheckAt} is not null`),
    // The daily refund sweep: paid orders, least recently checked first.
    index("credit_pack_order_refund_check_idx")
      .on(table.refundCheckedAt, table.paidAt)
      .where(sql`${table.status} = 'paid'`),
    check(
      "credit_pack_order_source_check",
      sql`${table.source} in (${quoted(BILLING_SOURCES)})`,
    ),
    check(
      "credit_pack_order_status_check",
      sql`${table.status} in (${quoted(PACK_ORDER_STATUSES)})`,
    ),
    check(
      "credit_pack_order_top_up_check",
      sql`(${table.topUpThresholdMicros} is null) = (${table.topUpMonthlyLimitCents} is null)`,
    ),
    check("credit_pack_order_credits_check", sql`${table.creditMicros} > 0`),
    check(
      "credit_pack_order_price_check",
      sql`${table.priceCents} is null or ${table.priceCents} >= 0`,
    ),
    check(
      "credit_pack_order_paid_check",
      sql`(${table.status} = 'paid') = (${table.paidAt} is not null and ${table.transactionId} is not null)`,
    ),
  ],
);

export type BillingSubscriptionRow = typeof billingSubscription.$inferSelect;
export type BillingAllowanceRow = typeof billingAllowance.$inferSelect;
export type BillingEventRow = typeof billingEvent.$inferSelect;
export type AutoTopUpRow = typeof autoTopUp.$inferSelect;
export type AutoTopUpChargeRow = typeof autoTopUpCharge.$inferSelect;
export type CreditPackOrderRow = typeof creditPackOrder.$inferSelect;
