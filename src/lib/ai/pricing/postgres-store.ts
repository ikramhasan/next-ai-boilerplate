import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { modelPrice, modelPriceSync } from "@/db/schema/model-price";
import type { PriceStore } from "./price-book.ts";

/**
 * The Postgres layer of the price book: `model_price` holds one row per
 * model, `model_price_sync` the catalogue's ETag, last check and the
 * cross-instance refresh lease.
 */
export function createPostgresPriceStore(db: NodePgDatabase): PriceStore {
  return {
    async load(provider) {
      const [prices, syncRows] = await Promise.all([
        db
          .select({
            modelId: modelPrice.modelId,
            pricing: modelPrice.pricing,
            source: modelPrice.source,
            fetchedAt: modelPrice.fetchedAt,
          })
          .from(modelPrice)
          .where(eq(modelPrice.provider, provider)),
        db
          .select({
            etag: modelPriceSync.etag,
            checkedAt: modelPriceSync.checkedAt,
          })
          .from(modelPriceSync)
          .where(eq(modelPriceSync.provider, provider)),
      ]);
      return { prices, sync: syncRows[0] ?? null };
    },

    async claimRefresh(provider, { source, dueBefore, leaseUntil, now }) {
      await db
        .insert(modelPriceSync)
        .values({ provider, source })
        .onConflictDoNothing();
      // One statement, so two instances racing for the lease cannot both
      // win: Postgres re-checks the WHERE clause after the row lock.
      const [claimed] = await db
        .update(modelPriceSync)
        .set({ leaseUntil })
        .where(
          and(
            eq(modelPriceSync.provider, provider),
            or(
              isNull(modelPriceSync.leaseUntil),
              lte(modelPriceSync.leaseUntil, now),
            ),
            or(
              isNull(modelPriceSync.checkedAt),
              lte(modelPriceSync.checkedAt, dueBefore),
            ),
          ),
        )
        .returning({ etag: modelPriceSync.etag });
      return claimed ? { etag: claimed.etag } : null;
    },

    async completeRefresh(provider, { checkedAt, fetched }) {
      await db.transaction(async (tx) => {
        if (fetched) {
          const rows = Object.entries(fetched.prices).map(
            ([modelId, pricing]) => ({
              provider,
              modelId,
              pricing,
              source: fetched.source,
              etag: fetched.etag,
              fetchedAt: checkedAt,
            }),
          );
          if (rows.length > 0) {
            await tx
              .insert(modelPrice)
              .values(rows)
              .onConflictDoUpdate({
                target: [modelPrice.provider, modelPrice.modelId],
                set: {
                  pricing: sql`excluded.pricing`,
                  source: sql`excluded.source`,
                  etag: sql`excluded.etag`,
                  fetchedAt: sql`excluded.fetched_at`,
                },
              });
          }
        }
        await tx
          .update(modelPriceSync)
          .set({
            checkedAt,
            leaseUntil: null,
            lastError: null,
            lastErrorAt: null,
            ...(fetched ? { etag: fetched.etag, fetchedAt: checkedAt } : {}),
          })
          .where(eq(modelPriceSync.provider, provider));
      });
    },

    async failRefresh(provider, { error, at, retryAt }) {
      await db
        .update(modelPriceSync)
        .set({
          lastError: error.slice(0, 2000),
          lastErrorAt: at,
          leaseUntil: retryAt,
        })
        .where(eq(modelPriceSync.provider, provider));
    },
  };
}
