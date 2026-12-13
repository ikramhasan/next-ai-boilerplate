import type { ModelPricing, PriceCard } from "./schema.mts";

/*
 * Guards every price refresh so a bad upstream edit (a typo, a unit change,
 * a dropped field) cannot silently reprice everything. A model's new price
 * is rejected as a whole, and its old price kept, when any of its rates:
 *
 * - is zero, negative or not finite;
 * - is more than `maxRatio` (10x) above or below the stored rate;
 * - disappears (fast mode or a context tier the stored price had), which
 *   would otherwise make calls silently cheaper.
 *
 * New models (no stored price) are accepted if their rates are valid.
 * Plain Node safe: no `@/` imports.
 */

const DEFAULT_MAX_PRICE_RATIO = 10;

const RATE_KEYS = ["input", "output", "cacheRead", "cacheWrite"] as const;

export interface PriceRejection {
  modelId: string;
  reason: string;
}

export interface GuardResult {
  /** New prices that passed; store these. */
  accepted: Record<string, ModelPricing>;
  /** Models whose new price was refused; keep their old price. */
  rejected: PriceRejection[];
}

/** Flatten a price into `path -> USD per MTok`, e.g. `fast.tier>100000.input`. */
function flattenPricing(pricing: ModelPricing): Map<string, number> {
  const rates = new Map<string, number>();
  const addCard = (prefix: string, card: PriceCard) => {
    for (const key of RATE_KEYS) {
      rates.set(`${prefix}.${key}`, card[key]);
    }
    for (const tier of card.contextTiers) {
      for (const key of RATE_KEYS) {
        rates.set(
          `${prefix}.tier>${tier.aboveInputTokens}.${key}`,
          tier.rates[key],
        );
      }
    }
  };
  addCard("standard", pricing.standard);
  if (pricing.fast) {
    addCard("fast", pricing.fast);
  }
  return rates;
}

function checkModel(
  previous: ModelPricing | undefined,
  next: ModelPricing,
  maxRatio: number,
): string | null {
  const nextRates = flattenPricing(next);
  for (const [path, value] of nextRates) {
    if (!Number.isFinite(value) || value <= 0) {
      return `${path} is ${value}`;
    }
  }
  if (!previous) {
    return null;
  }
  for (const [path, before] of flattenPricing(previous)) {
    const after = nextRates.get(path);
    if (after === undefined) {
      return `${path} was removed (was ${before})`;
    }
    const ratio = after / before;
    if (ratio > maxRatio || ratio < 1 / maxRatio) {
      return `${path} changed from ${before} to ${after}, more than ${maxRatio}x`;
    }
  }
  return null;
}

export function guardPriceUpdate(
  previous: Readonly<Record<string, ModelPricing>>,
  incoming: Readonly<Record<string, ModelPricing>>,
  maxRatio: number = DEFAULT_MAX_PRICE_RATIO,
): GuardResult {
  const accepted: Record<string, ModelPricing> = {};
  const rejected: PriceRejection[] = [];
  for (const [modelId, next] of Object.entries(incoming)) {
    const reason = checkModel(previous[modelId], next, maxRatio);
    if (reason) {
      rejected.push({ modelId, reason });
    } else {
      accepted[modelId] = next;
    }
  }
  return { accepted, rejected };
}

/** Human-readable lines for what changed between two price lists. */
export function describePriceChanges(
  previous: Readonly<Record<string, ModelPricing>>,
  next: Readonly<Record<string, ModelPricing>>,
): string[] {
  const lines: string[] = [];
  const ids = [...new Set([...Object.keys(previous), ...Object.keys(next)])];
  for (const modelId of ids.sort()) {
    const before = previous[modelId];
    const after = next[modelId];
    if (!before) {
      lines.push(`+ ${modelId} (new)`);
      continue;
    }
    if (!after) {
      lines.push(`- ${modelId} (no longer listed; old price kept)`);
      continue;
    }
    const beforeRates = flattenPricing(before);
    const afterRates = flattenPricing(after);
    const paths = [
      ...new Set([...beforeRates.keys(), ...afterRates.keys()]),
    ].sort();
    for (const path of paths) {
      const from = beforeRates.get(path);
      const to = afterRates.get(path);
      if (from !== to) {
        lines.push(
          `~ ${modelId} ${path}: ${from ?? "none"} -> ${to ?? "none"}`,
        );
      }
    }
  }
  return lines;
}
