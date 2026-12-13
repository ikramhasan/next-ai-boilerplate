import type { PriceQuote } from "./price-book.ts";
import type { PriceCard, TokenRates } from "./schema.mts";

/*
 * Pure cost calculator: (usage of one model call, the price that applied)
 * -> integer cost breakdown plus the exact rates used, for storing.
 *
 * MONEY UNIT: nano-dollars (1 nUSD = $0.000000001), as integers.
 *   Published rates are USD per million tokens. One token at $X/MTok costs
 *   X * 1000 nUSD, so every rate with up to three decimals ($0.125, $0.01)
 *   is a whole number of nUSD per token and nothing rounds today. The
 *   cheapest rate in use, a Haiku 5.5 cache read at $0.01/MTok, is 10 nUSD
 *   per token.
 *
 * ROUNDING: rates are converted to integer picodollars per token (USD/MTok
 *   * 1e6; the schema rejects rates with more than six decimals), each
 *   component is computed exactly in BigInt as tokens * rate and then
 *   rounded half up to whole nUSD once. The total is the sum of the rounded
 *   components, so components always add up to the total. No floating point
 *   is involved in any stored number. A JS number holds nUSD exactly up to
 *   2^53, about $9 million.
 *
 * ANTHROPIC BILLING RULES ENCODED (platform.claude.com/docs/en/about-claude/
 * pricing, checked 2026-12-14):
 *   - Context tier (Haiku 5.5): "a request whose prompt is over 100,000
 *     tokens pays higher prices. A request's prompt length counts all of its
 *     input tokens, including cache reads and cache writes." The whole
 *     request, output included, moves to the tier's rates, not just the
 *     excess. Strictly greater than the threshold.
 *   - Cache writes: 5-minute writes are 1.25x base input (models.dev's
 *     `cache_write`); 1-hour writes are 2x base input, derived here because
 *     models.dev does not publish them. Multipliers apply on top of the
 *     tier and fast-mode input rate.
 *   - Reasoning tokens are billed as output and are already included in
 *     `outputTokens` ("output_tokens remains the inclusive, authoritative
 *     total used for billing"); they are reported, never added again.
 *   - Fast mode: the model's fast rates replace the standard ones, cache
 *     multipliers on top. `usage.raw.speed` wins over the caller's option.
 *   - `inference_geo: "us"` multiplies every token rate by 1.1.
 */

export type Speed = "standard" | "fast";
export type InferenceGeo = "global" | "us";

/** Multiplier for 1-hour cache writes, relative to the input rate. */
export const ONE_HOUR_CACHE_WRITE_MULTIPLIER = 2;

const PICO_PER_NANO = 1000n;

/** The usage fields we read. The AI SDK's `LanguageModelUsage` fits. */
export interface UsageInput {
  inputTokens?: number | undefined;
  inputTokenDetails?: {
    noCacheTokens?: number | undefined;
    cacheReadTokens?: number | undefined;
    cacheWriteTokens?: number | undefined;
  };
  outputTokens?: number | undefined;
  outputTokenDetails?: {
    textTokens?: number | undefined;
    reasoningTokens?: number | undefined;
  };
  totalTokens?: number | undefined;
  /** The provider's own usage object (Anthropic's `usage`). */
  raw?: unknown;
}

/**
 * A per-request charge outside token pricing, such as server-side web
 * search. Not priced by this module yet: callers that add server tools pass
 * them in and they are added to the total.
 */
export interface ExtraCharge {
  /** e.g. `web_search`. */
  kind: string;
  quantity: number;
  /** Price of one unit in nUSD. */
  unitNanoUsd: number;
}

export interface TokenCounts {
  /** All input: uncached + cache reads + cache writes. */
  input: number;
  inputNoCache: number;
  cacheRead: number;
  /** All cache writes: 5-minute + 1-hour. */
  cacheWrite: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  /** All output, reasoning included. */
  output: number;
  /** Part of `output`; null when the provider did not say. */
  reasoning: number | null;
  /** `input + output`. */
  total: number;
}

/** Every amount is integer nano-dollars. */
export interface CostBreakdown {
  unit: "nano-usd";
  inputNoCache: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  /** `cacheWrite5m + cacheWrite1h`. */
  cacheWrite: number;
  output: number;
  extras: (ExtraCharge & { nanoUsd: number })[];
  /** Sum of every component above. */
  total: number;
}

/** The exact price a cost was computed with. Store it next to the cost. */
export interface AppliedPrice {
  provider: string;
  modelId: string;
  source: string;
  origin: PriceQuote["origin"];
  /** When the source published this price to us, ISO 8601. */
  fetchedAt: string;
  speed: Speed;
  /** The context tier applied, or null for base rates. */
  contextTier: { aboveInputTokens: number } | null;
  inferenceGeo: InferenceGeo;
  /** 1, or 1.1 for US-only inference. Applied on top of `usdPerMTok`. */
  multiplier: number;
  /** USD per million tokens after speed and tier, before `multiplier`. */
  usdPerMTok: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite5m: number;
    cacheWrite1h: number;
  };
}

export type UnpricedReason =
  | "unknown-model"
  | "fast-price-unknown"
  | "price-model-mismatch";

export type CostWarning =
  /** A token count was negative or not an integer; counted as zero. */
  | "invalid-token-count"
  /** No 5m/1h split for cache writes; all priced at the 1-hour rate. */
  | "cache-write-ttl-unknown"
  /** The caller's speed disagreed with what the provider reported. */
  | "speed-mismatch"
  /** Server tools ran that no extra charge covers (e.g. web search). */
  | "unpriced-server-tool-use"
  /** Iterations from another model (advisor, fallback) not priced here. */
  | "other-model-iterations";

export interface UsageCost {
  modelId: string;
  tokens: TokenCounts;
  /** Null when the price is unknown; `tokens` are still accurate. */
  cost: CostBreakdown | null;
  price: AppliedPrice | null;
  unpricedReason: UnpricedReason | null;
  warnings: CostWarning[];
}

export interface CalculateCostInput {
  /** The model that actually served the call (the response's model id). */
  modelId: string;
  usage: UsageInput;
  /** From `getModelPrice(modelId)`; null when unknown. */
  price: PriceQuote | null;
  /** What the request asked for. `usage.raw.speed` overrides it. */
  speed?: Speed;
  /** What the request asked for. `usage.raw.inference_geo` overrides it. */
  inferenceGeo?: InferenceGeo;
  /** Per-request charges outside token pricing (extension point). */
  extraCharges?: ExtraCharge[];
}

// --- Reading usage ----------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readPath(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[key];
  }
  return current;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function normaliseTokens(
  usage: UsageInput,
  warnings: Set<CostWarning>,
): TokenCounts {
  const read = (value: number | undefined): number | undefined => {
    // Providers send null as well as undefined for "not reported".
    if (value == null) {
      return undefined;
    }
    if (isCount(value)) {
      return value;
    }
    warnings.add("invalid-token-count");
    return 0;
  };

  const details = usage.inputTokenDetails;
  const cacheRead = read(details?.cacheReadTokens) ?? 0;
  const cacheWrite = read(details?.cacheWriteTokens) ?? 0;
  const inputTotal = read(usage.inputTokens);
  const inputNoCache =
    read(details?.noCacheTokens) ??
    Math.max(0, (inputTotal ?? 0) - cacheRead - cacheWrite);
  const output = read(usage.outputTokens) ?? 0;
  const reasoning = read(usage.outputTokenDetails?.reasoningTokens) ?? null;

  // Split cache writes by TTL from Anthropic's raw usage when it adds up.
  let cacheWrite5m = 0;
  let cacheWrite1h = 0;
  if (cacheWrite > 0) {
    const split = readPath(usage.raw, "cache_creation");
    const fiveMinute = readPath(split, "ephemeral_5m_input_tokens") ?? 0;
    const oneHour = readPath(split, "ephemeral_1h_input_tokens") ?? 0;
    if (
      isCount(fiveMinute) &&
      isCount(oneHour) &&
      fiveMinute + oneHour === cacheWrite
    ) {
      cacheWrite5m = fiveMinute;
      cacheWrite1h = oneHour;
    } else {
      // Unknown split: charge the dearer 1-hour rate rather than undercharge.
      cacheWrite1h = cacheWrite;
      warnings.add("cache-write-ttl-unknown");
    }
  }

  const input = inputNoCache + cacheRead + cacheWrite;
  return {
    input,
    inputNoCache,
    cacheRead,
    cacheWrite,
    cacheWrite5m,
    cacheWrite1h,
    output,
    reasoning,
    total: input + output,
  };
}

function resolveSpeed(input: CalculateCostInput, warnings: Set<CostWarning>) {
  const reported = readPath(input.usage.raw, "speed");
  if (reported === "fast" || reported === "standard") {
    if (input.speed && input.speed !== reported) {
      warnings.add("speed-mismatch");
    }
    return reported;
  }
  return input.speed ?? "standard";
}

function resolveGeo(input: CalculateCostInput): InferenceGeo {
  const reported = readPath(input.usage.raw, "inference_geo");
  if (reported === "us" || reported === "global") {
    return reported;
  }
  return input.inferenceGeo ?? "global";
}

function checkRawExtras(
  raw: unknown,
  extras: readonly ExtraCharge[],
  warnings: Set<CostWarning>,
) {
  const searches = readPath(raw, "server_tool_use", "web_search_requests");
  if (
    isCount(searches) &&
    searches > 0 &&
    !extras.some((extra) => extra.kind === "web_search")
  ) {
    warnings.add("unpriced-server-tool-use");
  }
  const iterations = readPath(raw, "iterations");
  if (
    Array.isArray(iterations) &&
    iterations.some((iteration) => {
      const type = readPath(iteration, "type");
      return type === "advisor_message" || type === "fallback_message";
    })
  ) {
    warnings.add("other-model-iterations");
  }
}

// --- Arithmetic -------------------------------------------------------------

/** USD per MTok -> integer picodollars per token. */
function toPicoPerToken(usdPerMTok: number): bigint {
  return BigInt(Math.round(usdPerMTok * 1e6));
}

/** round_half_up(tokens * pico * num / den) in nUSD. */
function componentNano(
  tokens: number,
  picoPerToken: bigint,
  multiplier: { num: bigint; den: bigint },
): number {
  const numerator = BigInt(tokens) * picoPerToken * multiplier.num;
  const denominator = PICO_PER_NANO * multiplier.den;
  const rounded = (numerator * 2n + denominator) / (2n * denominator);
  return Number(rounded);
}

function selectRates(
  card: PriceCard,
  promptTokens: number,
): { rates: TokenRates; tier: { aboveInputTokens: number } | null } {
  let selected: PriceCard["contextTiers"][number] | undefined;
  for (const tier of card.contextTiers) {
    if (
      promptTokens > tier.aboveInputTokens &&
      (!selected || tier.aboveInputTokens > selected.aboveInputTokens)
    ) {
      selected = tier;
    }
  }
  if (selected) {
    return {
      rates: selected.rates,
      tier: { aboveInputTokens: selected.aboveInputTokens },
    };
  }
  return { rates: card, tier: null };
}

/**
 * Price one model call. Pure and synchronous; never throws for bad usage
 * data (bad counts become zero and add a warning).
 */
export function calculateCost(input: CalculateCostInput): UsageCost {
  const warnings = new Set<CostWarning>();
  const tokens = normaliseTokens(input.usage, warnings);
  const extras = input.extraCharges ?? [];
  checkRawExtras(input.usage.raw, extras, warnings);
  const speed = resolveSpeed(input, warnings);
  const inferenceGeo = resolveGeo(input);

  const unpriced = (reason: UnpricedReason): UsageCost => ({
    modelId: input.modelId,
    tokens,
    cost: null,
    price: null,
    unpricedReason: reason,
    warnings: [...warnings],
  });

  const quote = input.price;
  if (!quote) {
    return unpriced("unknown-model");
  }
  if (quote.modelId !== input.modelId) {
    return unpriced("price-model-mismatch");
  }
  const card = speed === "fast" ? quote.pricing.fast : quote.pricing.standard;
  if (!card) {
    return unpriced("fast-price-unknown");
  }

  const { rates, tier } = selectRates(card, tokens.input);
  const cacheWrite1hRate = rates.input * ONE_HOUR_CACHE_WRITE_MULTIPLIER;
  const multiplier =
    inferenceGeo === "us" ? { num: 11n, den: 10n } : { num: 1n, den: 1n };

  const inputNoCache = componentNano(
    tokens.inputNoCache,
    toPicoPerToken(rates.input),
    multiplier,
  );
  const cacheRead = componentNano(
    tokens.cacheRead,
    toPicoPerToken(rates.cacheRead),
    multiplier,
  );
  const cacheWrite5m = componentNano(
    tokens.cacheWrite5m,
    toPicoPerToken(rates.cacheWrite),
    multiplier,
  );
  const cacheWrite1h = componentNano(
    tokens.cacheWrite1h,
    // 2x input is computed on the integer rate, so it stays exact.
    toPicoPerToken(rates.input) * BigInt(ONE_HOUR_CACHE_WRITE_MULTIPLIER),
    multiplier,
  );
  const output = componentNano(
    tokens.output,
    toPicoPerToken(rates.output),
    multiplier,
  );
  const pricedExtras = extras.map((extra) => ({
    ...extra,
    nanoUsd:
      isCount(extra.quantity) && isCount(extra.unitNanoUsd)
        ? extra.quantity * extra.unitNanoUsd
        : 0,
  }));
  const total =
    inputNoCache +
    cacheRead +
    cacheWrite5m +
    cacheWrite1h +
    output +
    pricedExtras.reduce((sum, extra) => sum + extra.nanoUsd, 0);

  return {
    modelId: input.modelId,
    tokens,
    cost: {
      unit: "nano-usd",
      inputNoCache,
      cacheRead,
      cacheWrite5m,
      cacheWrite1h,
      cacheWrite: cacheWrite5m + cacheWrite1h,
      output,
      extras: pricedExtras,
      total,
    },
    price: {
      provider: quote.provider,
      modelId: quote.modelId,
      source: quote.source,
      origin: quote.origin,
      fetchedAt: quote.fetchedAt,
      speed,
      contextTier: tier,
      inferenceGeo,
      multiplier: inferenceGeo === "us" ? 1.1 : 1,
      usdPerMTok: {
        input: rates.input,
        output: rates.output,
        cacheRead: rates.cacheRead,
        cacheWrite5m: rates.cacheWrite,
        cacheWrite1h: cacheWrite1hRate,
      },
    },
    unpricedReason: null,
    warnings: [...warnings],
  };
}
