import { jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps, timestamptz } from "../columns";

/**
 * Per-model pricing fetched from an upstream price list, one row per
 * provider and model. `pricing` holds a `ModelPricing` object from
 * `src/lib/ai/pricing/schema.mts` (US dollars per million tokens, as
 * published); readers validate it with that module's zod schema.
 */
export const modelPrice = pgTable(
  "model_price",
  {
    id: primaryId(),
    /** e.g. `anthropic`. */
    provider: text().notNull(),
    /** The provider's model id, e.g. `claude-sonnet-5-6`. */
    modelId: text().notNull(),
    /** Prices as published by `source` (per-token rates, cache rates, ...). */
    pricing: jsonb().$type<Record<string, unknown>>().notNull(),
    /** Where the price came from (a URL or a short source name). */
    source: text().notNull(),
    /** HTTP ETag of the source document, for conditional refetches. */
    etag: text(),
    /** When the price was last fetched from `source`. */
    fetchedAt: timestamptz().notNull(),
    ...timestamps(),
  },
  // A unique index, not a `unique()` constraint: see "Composite unique keys"
  // in AGENTS.md. Named explicitly (the generated name keeps camelCase).
  (table) => [
    uniqueIndex("model_price_provider_model_id_key").on(
      table.provider,
      table.modelId,
    ),
  ],
);

export type ModelPrice = typeof modelPrice.$inferSelect;
export type NewModelPrice = typeof modelPrice.$inferInsert;

/**
 * One row per provider: the state of the upstream price list as a whole.
 *
 * - `etag` and `checkedAt` drive conditional refetches: a 304 moves
 *   `checkedAt` forward without touching any price.
 * - `leaseUntil` is a cross-instance lock and a retry backoff in one. An
 *   instance claims a refresh with a single conditional UPDATE that only
 *   succeeds while the lease is free, so concurrent servers never fetch the
 *   catalogue at the same time. After a failure the lease is set to a later
 *   time, which spaces out retries.
 */
export const modelPriceSync = pgTable("model_price_sync", {
  /** e.g. `anthropic`. */
  provider: text().primaryKey(),
  /** Where prices are fetched from, e.g. `https://models.dev/api.json`. */
  source: text().notNull(),
  /** ETag of the last full (200) response. */
  etag: text(),
  /** Last full (200) response whose prices were stored. */
  fetchedAt: timestamptz(),
  /** Last successful check, 200 or 304. Refreshes are due a day after it. */
  checkedAt: timestamptz(),
  /** While in the future, no instance starts another refresh. */
  leaseUntil: timestamptz(),
  /** The most recent refresh failure, cleared by the next success. */
  lastError: text(),
  lastErrorAt: timestamptz(),
  ...timestamps(),
});

export type ModelPriceSync = typeof modelPriceSync.$inferSelect;
