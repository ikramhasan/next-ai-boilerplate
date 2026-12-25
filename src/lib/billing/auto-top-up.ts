import { CREDIT_PACKS, PACK_IDS, type PackId } from "./packs.ts";

/*
 * Auto top-up (AGENTS.md "Billing"): a credit pack bought on the card the
 * user saved, without them, when their balance runs low. Client-safe and
 * pure: what can be chosen, what fits a month's limit, and what each
 * answer from the provider means. `auto-top-up-store.ts` does the work.
 */

/** Whole credits: buy when the balance is below this. */
export const TOP_UP_THRESHOLDS = [100, 250, 500, 1000, 2500, 5000] as const;

/** US cents: the most automatic purchases may take in a month, tax included. */
export const TOP_UP_LIMITS = [
  2000, 5000, 10_000, 20_000, 50_000, 100_000,
] as const;

export interface AutoTopUpChoice {
  pack: PackId;
  /** Whole credits. */
  threshold: number;
  /** US cents a calendar month (UTC), tax included. */
  monthlyLimitCents: number;
}

/**
 * The levels a pack can be bought at: at most half of it, so one purchase
 * clears the level instead of setting off the next.
 */
export function thresholdsFor(pack: PackId): number[] {
  const most = CREDIT_PACKS[pack].credits / 2;
  return TOP_UP_THRESHOLDS.filter((credits) => credits <= most);
}

/**
 * The limits that make sense for a pack: at least twice its price, so tax
 * (known only once the card has been charged) never leaves no room for one.
 */
export function limitsFor(pack: PackId): number[] {
  const least = CREDIT_PACKS[pack].priceCents * 2;
  return TOP_UP_LIMITS.filter((cents) => cents >= least);
}

export function isAllowedChoice(choice: AutoTopUpChoice): boolean {
  return (
    thresholdsFor(choice.pack).includes(choice.threshold) &&
    limitsFor(choice.pack).includes(choice.monthlyLimitCents)
  );
}

/** What the form starts from. */
export const DEFAULT_TOP_UP: AutoTopUpChoice = {
  pack: PACK_IDS[0],
  threshold: 250,
  monthlyLimitCents: 5000,
};

/** The same choice for another pack: kept where allowed, else the nearest. */
export function choiceForPack(
  choice: AutoTopUpChoice,
  pack: PackId,
): AutoTopUpChoice {
  const nearest = (allowed: number[], wanted: number) =>
    allowed.reduce((best, value) =>
      Math.abs(value - wanted) < Math.abs(best - wanted) ? value : best,
    );
  return {
    pack,
    threshold: nearest(thresholdsFor(pack), choice.threshold),
    monthlyLimitCents: nearest(limitsFor(pack), choice.monthlyLimitCents),
  };
}

/**
 * What a pack will take from the card, tax included: its price at the rate
 * the last payment was taxed. The provider adds the tax and only says how
 * much once it charged.
 */
export function expectedCents(
  priceCents: number,
  last: { priceCents: number; paidCents: number },
): number {
  return last.priceCents > 0 && last.paidCents > last.priceCents
    ? Math.ceil((priceCents * last.paidCents) / last.priceCents)
    : priceCents;
}

/** Why auto top-up is off. `user` and `plan` are nobody's failure. */
export const TOP_UP_OFF_REASONS = [
  /** They turned it off. */
  "user",
  /** The plan ended: packs are for subscribers. */
  "plan",
  /** The card was declined. */
  "declined",
  /** The saved card can't be charged any more. */
  "card",
  /** The pack is no longer sold as it was when they agreed to it. */
  "price",
  /** A pack was refunded: buying another at once would undo it. */
  "refunded",
  /** Their bank disputed a payment. */
  "disputed",
  /** The provider never said what became of a charge. */
  "unknown",
] as const;
export type TopUpOffReason = (typeof TOP_UP_OFF_REASONS)[number];

/** Off for one of these is worth an email: the user did not do it. */
export function isWorthTelling(reason: TopUpOffReason): boolean {
  return reason !== "user" && reason !== "plan";
}

export type FailureVerdict =
  /** Switch it off; `forgetCard`: a new checkout is needed to turn it on. */
  | { off: TopUpOffReason; forgetCard: boolean }
  /** Not about this card: leave it on, try again after this long. */
  | { holdMs: number; operator: boolean };

const HOUR = 60 * 60 * 1000;

/**
 * What a charge that took no money means, by the provider's code. A
 * decline switches it off at once: the user decides about their card, not
 * a retry (the provider also blocks a card after a few).
 */
export function verdictOf(code: string | null): FailureVerdict {
  switch (code) {
    case "consent_revoked":
    case "card_unavailable":
    case "card_do_not_retry":
      return { off: "card", forgetCard: true };
    case "over_customer_monthly_ceiling":
      return { holdMs: 24 * HOUR, operator: false };
    case "saved_card_charges_unavailable":
    case "product_not_top_up_enabled":
    case "charge_unavailable":
    case "over_per_charge_ceiling":
    case "over_store_daily_ceiling":
    case "credits_required":
    case "credits_account_required":
    case "refused":
      return { holdMs: HOUR, operator: true };
    default:
      // `card_declined`, `risk_declined`, `reattempt_limit`, and anything
      // new: never keep trying a card on a reason we cannot read.
      return { off: "declined", forgetCard: false };
  }
}

/** The page's view of it. */
export interface AutoTopUpView {
  on: boolean;
  /** What is set, or was last; null: never set up. */
  choice: AutoTopUpChoice | null;
  /** A card is saved: turning it on needs no checkout. */
  hasCard: boolean;
  /** Why it is off; null while on or never set up. */
  offReason: TopUpOffReason | null;
  /** On, but not buying: the month's limit, or the plan (`hold`). */
  waiting: "limit" | "hold" | null;
  /** False once it is no longer offered: it can only be turned off. */
  canChange: boolean;
}
