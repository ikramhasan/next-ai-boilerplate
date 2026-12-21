/*
 * The paid plans (AGENTS.md "Billing"). Client-safe and pure: this is the
 * one place a plan's price and credits are written down. The products at
 * the billing provider are created from it (`pnpm billing:provision`) and
 * checked against it before every checkout (`products.ts`).
 *
 * A plan's credits are a monthly allowance that does not roll over; a
 * yearly subscriber gets it month by month (`allowance.ts`).
 */

export const PLAN_IDS = ["plus", "pro", "max"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];

export interface Plan {
  id: PlanId;
  /** Display name. A brand name: the same in every language. */
  name: string;
  /** Higher is more: decides what is an upgrade. */
  rank: number;
  /** Whole credits granted for each month of a paid period. */
  creditsPerMonth: number;
  /** US cents for one billing period, before tax. */
  priceCents: Record<BillingInterval, number>;
}

/** Yearly is ten months' price: "2 months free". */
export const PLANS: Record<PlanId, Plan> = {
  plus: {
    id: "plus",
    name: "Plus",
    rank: 1,
    creditsPerMonth: 2000,
    priceCents: { month: 2000, year: 20_000 },
  },
  pro: {
    id: "pro",
    name: "Pro",
    rank: 2,
    creditsPerMonth: 10_000,
    priceCents: { month: 10_000, year: 100_000 },
  },
  max: {
    id: "max",
    name: "Max",
    rank: 3,
    creditsPerMonth: 20_000,
    priceCents: { month: 20_000, year: 200_000 },
  },
};

/** The currency every plan is priced in. */
export const PLAN_CURRENCY = "USD";

/** A plan at a billing interval: what a subscription is for. */
export interface PlanChoice {
  plan: PlanId;
  interval: BillingInterval;
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return (BILLING_INTERVALS as readonly unknown[]).includes(value);
}

/*
 * Products at the provider are found by `external_id`, never by an id in
 * the environment: the same code runs against the test store, the live
 * store and the mock. A price change is a new product with a new external
 * id: move the old one to `LEGACY_PRODUCTS` so its subscribers keep their
 * plan, and give the plan the new id here.
 */

export interface CatalogueProduct extends PlanChoice {
  externalId: string;
  /** The product new subscriptions are sold on. */
  current: boolean;
}

const INTERVAL_SUFFIX: Record<BillingInterval, string> = {
  month: "monthly",
  year: "yearly",
};

/** `plus-monthly`: the product a plan is sold as today. */
export function externalIdOf(choice: PlanChoice): string {
  return `${choice.plan}-${INTERVAL_SUFFIX[choice.interval]}`;
}

/** Products no longer sold whose subscribers keep their plan. */
const LEGACY_PRODUCTS: readonly Omit<CatalogueProduct, "current">[] = [];

/** Every product the app recognises, current ones first. */
export function catalogueProducts(): CatalogueProduct[] {
  const current = PLAN_IDS.flatMap((plan) =>
    BILLING_INTERVALS.map((interval) => ({
      plan,
      interval,
      externalId: externalIdOf({ plan, interval }),
      current: true,
    })),
  );
  return [
    ...current,
    ...LEGACY_PRODUCTS.map((product) => ({ ...product, current: false })),
  ];
}

/** The plan behind a provider product, or null for a product not ours. */
export function planOfExternalId(
  externalId: string | null | undefined,
): PlanChoice | null {
  if (!externalId) {
    return null;
  }
  const product = catalogueProducts().find(
    (item) => item.externalId === externalId,
  );
  return product ? { plan: product.plan, interval: product.interval } : null;
}

export function sameChoice(a: PlanChoice, b: PlanChoice): boolean {
  return a.plan === b.plan && a.interval === b.interval;
}

/**
 * Whether moving `from` → `to` happens now, with a prorated charge: the
 * plan does not go down and the commitment does not get shorter. Anything
 * else (a lower plan, yearly → monthly) waits for the end of the paid
 * period (`reconcile.ts`), because the provider would otherwise restart the
 * period on the spot.
 */
export function isUpgrade(from: PlanChoice, to: PlanChoice): boolean {
  if (sameChoice(from, to)) {
    return false;
  }
  const up = PLANS[to.plan].rank >= PLANS[from.plan].rank;
  const longerOrSame =
    to.interval === from.interval ||
    (from.interval === "month" && to.interval === "year");
  return up && longerOrSame;
}

/**
 * What a plan at an interval is worth in recurring revenue a month, in US
 * cents: the monthly price, or the yearly price over twelve (rounded).
 * The list price, before tax: the admin revenue figures (MRR) are made of
 * it, frozen on each paid month (`billing_allowance.mrr_cents`).
 */
export function monthlyRecurringCents(choice: PlanChoice): number {
  const price = PLANS[choice.plan].priceCents[choice.interval];
  return choice.interval === "year" ? Math.round(price / 12) : price;
}
