import { chargeMicros } from "@/lib/credits/math";

/*
 * What tools pay their providers, per operation. Edit the prices here.
 *
 * Search and scraping APIs price per 1,000 requests (or pages), so that is
 * how a price is written: `usdPerThousand` is the provider's list price in
 * US dollars for 1,000 units. Every request a tool makes is recorded in
 * `tool_charge` with this price (frozen on the row), counts toward the
 * spend caps and the admin's spend figures, and is charged in credits with
 * the app's markup, exactly like a model call (`src/lib/credits/`).
 *
 * TinyFish Search and Fetch are free, so they cost 0: their requests are
 * still recorded (the admin's usage counts them) and charge nothing.
 *
 * To add a paid provider (say one that charges $5 per 1,000 searches):
 *
 *   1. Add its operation: `"acme.search": { label: "Acme Search", usdPerThousand: 5, unit: "request" }`
 *      (check the provider's pricing page; plans and tiers differ).
 *   2. In the tool's step, before the request, call
 *      `assertCanPay(context, "acme.search")` (refuses a user with no
 *      credits left when the operation costs anything), and once the
 *      provider answered, `recordToolCharge(context, "acme.search", units)`
 *      (`tool-charge-store.ts`). See `web-client.ts`.
 *
 * A price change applies to requests made after the deploy; recorded
 * charges keep the price they were made at.
 */

export type ToolChargeUnit = "request" | "page";

export interface ToolPrice {
  /** How the admin's usage page names it, e.g. "Acme Search". */
  label: string;
  /** The provider's price for 1,000 units, in US dollars. 0 is free. */
  usdPerThousand: number;
  /** What one unit is: a request, or a page of a multi-page fetch. */
  unit: ToolChargeUnit;
}

export const TOOL_PRICES = {
  /** TinyFish Search (`searchWeb`): free. */
  "tinyfish.search": {
    label: "TinyFish Search",
    usdPerThousand: 0,
    unit: "request",
  },
  /** TinyFish Fetch (`readWebPage`): free, counted per page. */
  "tinyfish.fetch": {
    label: "TinyFish Fetch",
    usdPerThousand: 0,
    unit: "page",
  },
} as const satisfies Record<string, ToolPrice>;

export type ToolOperation = keyof typeof TOOL_PRICES;

const NANO_USD_PER_USD = 1_000_000_000;

/** An operation's price per 1,000 units in integer nano-dollars. */
export function pricePerThousandNanoUsd(operation: ToolOperation): number {
  const { usdPerThousand } = TOOL_PRICES[operation] as ToolPrice;
  if (!(Number.isFinite(usdPerThousand) && usdPerThousand >= 0)) {
    throw new RangeError(`The price of ${operation} must be 0 or more.`);
  }
  return Math.round(usdPerThousand * NANO_USD_PER_USD);
}

/**
 * An operation's label and unit for display; an operation no longer in
 * `TOOL_PRICES` (recorded before it was removed) shows as stored.
 */
export function describeOperation(operation: string): {
  label: string;
  unit: ToolChargeUnit;
} {
  const price = (TOOL_PRICES as Record<string, ToolPrice | undefined>)[
    operation
  ];
  return price
    ? { label: price.label, unit: price.unit }
    : { label: operation, unit: "request" };
}

/** Whether a request of this kind costs anything. */
export function isPaid(operation: ToolOperation): boolean {
  return pricePerThousandNanoUsd(operation) > 0;
}

export interface ToolChargeAmount {
  pricePerThousandNanoUsd: number;
  /** units × price / 1,000, rounded up to a whole nano-dollar. */
  costNanoUsd: number;
  /** The cost with the markup, in micro-credits, rounded up. */
  creditMicros: number;
}

/** Pure: what `units` of an operation cost and are charged at a markup. */
export function toolChargeOf(
  operation: ToolOperation,
  units: number,
  markupBps: number,
): ToolChargeAmount {
  if (!(Number.isSafeInteger(units) && units > 0)) {
    throw new RangeError("Units must be a positive integer.");
  }
  const price = pricePerThousandNanoUsd(operation);
  const costNanoUsd = Number((BigInt(units) * BigInt(price) + 999n) / 1000n);
  return {
    pricePerThousandNanoUsd: price,
    costNanoUsd,
    creditMicros: chargeMicros(costNanoUsd, markupBps),
  };
}
