import { jsonb, pgTable, text, unique } from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps, timestamptz } from "../columns";

/**
 * Per-model pricing fetched from an upstream price list, one row per
 * provider and model. The pricing agent owns the JSON shape and narrows
 * `pricing` with its own type.
 */
export const modelPrice = pgTable(
  "model_price",
  {
    id: primaryId(),
    /** e.g. `anthropic`. */
    provider: text().notNull(),
    /** The provider's model id, e.g. `claude-sonnet-4-5`. */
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
  // Named explicitly: the generated name would keep the camelCase key.
  (table) => [
    unique("model_price_provider_model_id_key").on(
      table.provider,
      table.modelId,
    ),
  ],
);

export type ModelPrice = typeof modelPrice.$inferSelect;
export type NewModelPrice = typeof modelPrice.$inferInsert;
