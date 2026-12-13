import { z } from "zod";

/*
 * Two shapes live here:
 *
 * 1. The slice of models.dev's catalogue we read. Loose about fields we do
 *    not use (models.dev adds fields often), strict about every number we
 *    charge by: a model whose prices are missing, zero, negative or not
 *    finite is rejected on its own, and the rest of the catalogue still loads.
 * 2. `ModelPricing`, our own normalised copy, stored in Postgres and in the
 *    committed snapshot. It does not change when models.dev's format does.
 *
 * All rates are US dollars per million tokens, as published.
 *
 * This module must stay runnable by plain Node (`pnpm prices:sync`): no
 * `@/` imports, no `server-only`, no `src/env.ts`.
 */

export const PROVIDER = "anthropic";
export const MODELS_DEV_URL = "https://models.dev/api.json";
export const MODELS_DEV_SOURCE = "models.dev";

/**
 * A published rate. Positive and finite, with at most six decimal places so
 * it converts exactly to integer picodollars per token (see `cost.ts`).
 */
const usdPerMTok = z
  .number()
  .positive()
  .max(100_000)
  .refine((value) => Math.abs(value * 1e6 - Math.round(value * 1e6)) < 1e-6, {
    message: "Rate has more than six decimal places.",
  });

// --- models.dev -------------------------------------------------------------

const modelsDevRates = z.looseObject({
  input: usdPerMTok,
  output: usdPerMTok,
  cache_read: usdPerMTok,
  cache_write: usdPerMTok,
});

const modelsDevTier = modelsDevRates.extend({
  // Only context tiers are understood. Any other kind makes the model
  // unpriceable rather than silently priced at the base rate.
  tier: z.looseObject({
    type: z.literal("context"),
    size: z.number().int().positive(),
  }),
});

const modelsDevCost = modelsDevRates.extend({
  tiers: z.array(modelsDevTier).optional(),
});

const modelsDevModelSchema = z.looseObject({
  id: z.string().min(1),
  cost: modelsDevCost,
  experimental: z
    .looseObject({
      modes: z
        .looseObject({
          fast: z.looseObject({ cost: modelsDevCost }).optional(),
        })
        .optional(),
    })
    .optional(),
});

type ModelsDevCost = z.infer<typeof modelsDevCost>;

/** The provider entry; each model is validated separately. */
const modelsDevProviderSchema = z.looseObject({
  id: z.literal(PROVIDER),
  models: z.record(z.string(), z.unknown()),
});

// --- Our shape --------------------------------------------------------------

const tokenRatesSchema = z.object({
  input: usdPerMTok,
  output: usdPerMTok,
  cacheRead: usdPerMTok,
  /** 5-minute cache write. The 1-hour rate is derived (see `cost.ts`). */
  cacheWrite: usdPerMTok,
});

const contextTierSchema = z.object({
  /**
   * The tier applies when the prompt (uncached input + cache reads + cache
   * writes) is strictly greater than this many tokens.
   */
  aboveInputTokens: z.number().int().positive(),
  rates: tokenRatesSchema,
});

const priceCardSchema = tokenRatesSchema.extend({
  contextTiers: z.array(contextTierSchema),
});

export const modelPricingSchema = z.object({
  standard: priceCardSchema,
  /** Fast mode (`speed: "fast"`), or null when the model has none. */
  fast: priceCardSchema.nullable(),
});

export type TokenRates = z.infer<typeof tokenRatesSchema>;
export type PriceCard = z.infer<typeof priceCardSchema>;
export type ModelPricing = z.infer<typeof modelPricingSchema>;

/** The committed fallback file, `snapshot.json`. */
export const priceSnapshotFileSchema = z.object({
  provider: z.literal(PROVIDER),
  source: z.string().min(1),
  etag: z.string().nullable(),
  fetchedAt: z.iso.datetime(),
  models: z.record(z.string(), modelPricingSchema),
});

export type PriceSnapshotFile = z.infer<typeof priceSnapshotFileSchema>;

// --- Conversion -------------------------------------------------------------

function toPriceCard(cost: ModelsDevCost): PriceCard {
  return {
    input: cost.input,
    output: cost.output,
    cacheRead: cost.cache_read,
    cacheWrite: cost.cache_write,
    contextTiers: (cost.tiers ?? [])
      .map((tier) => ({
        aboveInputTokens: tier.tier.size,
        rates: {
          input: tier.input,
          output: tier.output,
          cacheRead: tier.cache_read,
          cacheWrite: tier.cache_write,
        },
      }))
      .sort((a, b) => a.aboveInputTokens - b.aboveInputTokens),
  };
}

export interface SchemaRejection {
  modelId: string;
  reason: string;
}

export interface ParsedCatalogue {
  models: Record<string, ModelPricing>;
  /** Models skipped because their entry did not validate. */
  rejected: SchemaRejection[];
}

/**
 * Validate models.dev's `anthropic` entry and convert each model to
 * `ModelPricing`. Throws only when the provider entry itself is unusable;
 * a bad model is skipped and listed in `rejected`.
 */
export function parseAnthropicSlice(slice: unknown): ParsedCatalogue {
  const provider = modelsDevProviderSchema.safeParse(slice);
  if (!provider.success) {
    throw new Error(
      `models.dev "${PROVIDER}" entry is invalid: ${z.prettifyError(provider.error)}`,
    );
  }
  const models: Record<string, ModelPricing> = {};
  const rejected: SchemaRejection[] = [];
  for (const [key, value] of Object.entries(provider.data.models)) {
    const model = modelsDevModelSchema.safeParse(value);
    if (!model.success) {
      rejected.push({
        modelId: key,
        reason: z.prettifyError(model.error).replaceAll("\n", " "),
      });
      continue;
    }
    const fast = model.data.experimental?.modes?.fast?.cost;
    models[key] = {
      standard: toPriceCard(model.data.cost),
      fast: fast ? toPriceCard(fast) : null,
    };
  }
  if (Object.keys(models).length === 0) {
    throw new Error(`models.dev "${PROVIDER}" entry has no usable models.`);
  }
  return { models, rejected };
}
