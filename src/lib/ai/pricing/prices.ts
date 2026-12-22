import { log } from "@/lib/log";
import "server-only";
import { db } from "@/db/client";
import { fetchAnthropicCatalogue } from "./fetch-catalogue.mts";
import { createPostgresPriceStore } from "./postgres-store.ts";
import { createPriceBook, type PriceQuote } from "./price-book.ts";
import { priceSnapshotFileSchema } from "./schema.mts";
import snapshotJson from "./snapshot.json";

/*
 * The app's price book: memory, then Postgres, then the committed snapshot.
 * See `price-book.ts` for the layering and failure behaviour.
 */

const snapshot = priceSnapshotFileSchema.safeParse(snapshotJson);
if (!snapshot.success) {
  log.error("[prices] snapshot.json is invalid; it will not be used");
}

const priceBook = createPriceBook({
  store: createPostgresPriceStore(db),
  fetchCatalogue: (etag) => fetchAnthropicCatalogue({ etag }),
  snapshot: snapshot.success ? snapshot.data : null,
});

/**
 * The current price of an Anthropic model, or null if unknown. Never throws
 * and never waits on models.dev; may start a background refresh.
 */
export function getModelPrice(modelId: string): Promise<PriceQuote | null> {
  return priceBook.getPrice(modelId);
}
