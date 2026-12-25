import { PLAN_CURRENCY } from "./plans.ts";

/*
 * Credit packs (AGENTS.md "Billing"): a one-time purchase of credits that
 * never expire, sold only to subscribers who run short in the middle of a
 * month. Client-safe and pure: this is the one place a pack's price and
 * credits are written down. The products at the provider are created from
 * it (`pnpm billing:provision`) and checked against it before every
 * checkout (`products.ts`).
 *
 * A pack's credits are ordinary `credit_grant` rows (`credit_pack`) that
 * no month takes back: a plan's monthly credits are drawn first and
 * expire, a pack's are drawn last and stay (`allowance.ts`).
 */

export const PACK_IDS = [
  "credits-1000",
  "credits-5000",
  "credits-10000",
] as const;
export type PackId = (typeof PACK_IDS)[number];

export interface CreditPack {
  /** A current pack's `PackId`, or a retired one's id (`LEGACY_PACKS`). */
  id: string;
  /** Whole credits the pack adds. */
  credits: number;
  /** US cents, before tax. */
  priceCents: number;
}

/** The same rate as the plans (1 credit = 1 cent): no reason to subscribe less. */
export const CREDIT_PACKS: Record<PackId, CreditPack & { id: PackId }> = {
  "credits-1000": { id: "credits-1000", credits: 1000, priceCents: 1000 },
  "credits-5000": { id: "credits-5000", credits: 5000, priceCents: 5000 },
  "credits-10000": { id: "credits-10000", credits: 10_000, priceCents: 10_000 },
};

/**
 * The product a pack is sold as, found by `external_id` like a plan's. A
 * price change is a new pack id (and so a new product); the old id stays
 * in `LEGACY_PACKS` so an order still open on it is honoured.
 */
export function externalIdOfPack(pack: string): string {
  return pack;
}

/**
 * The product a pack is sold as for auto top-up: the same pack at the same
 * price, marked at the provider so that paying for it saves the card
 * (`top_ups_enabled`). Its own product, because the provider's checkout
 * then says the card will be charged later: a one-off purchase must not.
 */
export function autoExternalIdOfPack(pack: string): string {
  return `${pack}-auto`;
}

const AUTO_SUFFIX = "-auto";

/** Whether a provider product is a pack's auto top-up product. */
export function isAutoPackProduct(externalId: string | null): boolean {
  return externalId?.endsWith(AUTO_SUFFIX) === true;
}

/**
 * Packs no longer sold whose open orders are still honoured (a checkout
 * made before the change can still be paid). Ids are plain strings: the
 * database does not constrain `credit_pack_order.pack` to today's packs,
 * so retiring one needs no migration.
 */
const LEGACY_PACKS: readonly CreditPack[] = [];

/** The pack id when `id` is one sold today; null for a retired or unknown one. */
export function currentPackId(id: string): PackId | null {
  return (PACK_IDS as readonly string[]).includes(id) ? (id as PackId) : null;
}

/** The pack behind a provider product, or null for a product not ours. */
export function packOfExternalId(
  externalId: string | null | undefined,
): CreditPack | null {
  if (!externalId) {
    return null;
  }
  const id = externalId.endsWith(AUTO_SUFFIX)
    ? externalId.slice(0, -AUTO_SUFFIX.length)
    : externalId;
  return (
    Object.values(CREDIT_PACKS).find(
      (pack) => externalIdOfPack(pack.id) === id,
    ) ??
    LEGACY_PACKS.find((pack) => pack.id === id) ??
    null
  );
}

/** What each pack's product must look like at the provider, in Creem's names. */
export function expectedPackProduct(pack: PackId) {
  const { credits, priceCents } = CREDIT_PACKS[pack];
  return {
    external_id: externalIdOfPack(pack),
    // Shown on the checkout page and the receipt.
    name: `${credits.toLocaleString("en-US")} credits`,
    description: `${credits.toLocaleString("en-US")} credits that don't expire.`,
    price: priceCents,
    currency: PLAN_CURRENCY,
    billing_type: "onetime",
    billing_period: "once",
    tax_mode: "exclusive",
    tax_category: "saas",
  } as const;
}

/** The auto top-up product of a pack: the same, with the card saved. */
export function expectedAutoPackProduct(pack: PackId) {
  return {
    ...expectedPackProduct(pack),
    external_id: autoExternalIdOfPack(pack),
    top_ups_enabled: true,
  } as const;
}

/**
 * How many of an order's micro-credits a refund takes back: all of them
 * for a full refund, else the refunded share of what was paid, rounded up
 * (tax is in both amounts, so the share is the same). Never more than the
 * order added. Pure: the ledger appends the difference between this and
 * what was taken back already, so asking twice takes nothing twice.
 */
export function packRefundMicros({
  creditMicros,
  paymentStatus,
  amountPaidCents,
  refundedCents,
}: {
  creditMicros: number;
  paymentStatus: string;
  amountPaidCents: number;
  refundedCents: number;
}): number {
  if (paymentStatus === "refunded") {
    return creditMicros;
  }
  if (refundedCents <= 0 || amountPaidCents <= 0) {
    return 0;
  }
  if (refundedCents >= amountPaidCents) {
    return creditMicros;
  }
  // Integer maths: credits × refunded / paid, rounded up.
  const share = Math.ceil((creditMicros * refundedCents) / amountPaidCents);
  return Math.min(share, creditMicros);
}
