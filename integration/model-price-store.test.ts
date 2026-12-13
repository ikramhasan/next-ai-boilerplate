import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { modelPrice, modelPriceSync } from "@/db/schema/model-price";
import type { CatalogueFetchResult } from "@/lib/ai/pricing/fetch-catalogue.mts";
import { createPostgresPriceStore } from "@/lib/ai/pricing/postgres-store";
import {
  type CatalogueFetcher,
  createPriceBook,
  type PriceLogger,
} from "@/lib/ai/pricing/price-book";
import type { ModelPricing } from "@/lib/ai/pricing/schema.mts";

// Each test gets its own provider name, so real `anthropic` rows and other
// runs are never touched.
let provider = "";
const providers: string[] = [];

beforeEach(() => {
  provider = `integration-test-${crypto.randomUUID()}`;
  providers.push(provider);
});

afterAll(async () => {
  for (const name of providers) {
    await db.delete(modelPrice).where(eq(modelPrice.provider, name));
    await db.delete(modelPriceSync).where(eq(modelPriceSync.provider, name));
  }
  await closeDb();
});

const store = createPostgresPriceStore(db);

function pricing(input: number): ModelPricing {
  return {
    standard: {
      input,
      output: input * 5,
      cacheRead: input / 20,
      cacheWrite: input * 1.25,
      contextTiers: [],
    },
    fast: null,
  };
}

const silent: PriceLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

function claim(
  now: Date,
  options: { dueBefore?: Date; leaseMs?: number } = {},
) {
  return store.claimRefresh(provider, {
    source: "models.dev",
    dueBefore: options.dueBefore ?? now,
    leaseUntil: new Date(now.getTime() + (options.leaseMs ?? 60_000)),
    now,
  });
}

describe("Postgres price store", () => {
  it("starts empty", async () => {
    await expect(store.load(provider)).resolves.toEqual({
      prices: [],
      sync: null,
    });
  });

  it("lets exactly one of many concurrent claims win", async () => {
    const now = new Date();
    const claims = await Promise.all(
      Array.from({ length: 10 }, () => claim(now)),
    );
    expect(claims.filter((result) => result !== null)).toEqual([
      { etag: null },
    ]);
  });

  it("stores prices, records the check and releases the lease", async () => {
    const now = new Date();
    expect(await claim(now)).not.toBeNull();
    await store.completeRefresh(provider, {
      checkedAt: now,
      fetched: {
        etag: 'W/"v1"',
        source: "models.dev",
        prices: { "model-a": pricing(4), "model-b": pricing(2) },
      },
    });

    const { prices, sync } = await store.load(provider);
    expect(sync).toEqual({ etag: 'W/"v1"', checkedAt: now });
    expect(
      prices
        .map((row) => [row.modelId, row.pricing])
        .sort(([a], [b]) => String(a).localeCompare(String(b))),
    ).toEqual([
      ["model-a", pricing(4)],
      ["model-b", pricing(2)],
    ]);

    // Fresh now: not due until a day after `now`.
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    await expect(claim(new Date(), { dueBefore: dayAgo })).resolves.toBeNull();
    // A forced claim (dueBefore = now) works, and returns the stored ETag.
    await expect(claim(new Date())).resolves.toEqual({ etag: 'W/"v1"' });
  });

  it("keeps the ETag and prices on a 304", async () => {
    const first = new Date(Date.now() - 1000);
    await claim(first);
    await store.completeRefresh(provider, {
      checkedAt: first,
      fetched: {
        etag: 'W/"v1"',
        source: "models.dev",
        prices: { "model-a": pricing(4) },
      },
    });
    const second = new Date();
    await claim(second);
    await store.completeRefresh(provider, { checkedAt: second, fetched: null });

    const { prices, sync } = await store.load(provider);
    expect(sync).toEqual({ etag: 'W/"v1"', checkedAt: second });
    expect(prices[0]?.fetchedAt).toEqual(first);
  });

  it("holds the lease until the retry time after a failure", async () => {
    const now = new Date();
    await claim(now);
    const retryAt = new Date(now.getTime() + 15 * 60_000);
    await store.failRefresh(provider, {
      error: "fetch failed",
      at: now,
      retryAt,
    });

    await expect(claim(new Date(now.getTime() + 60_000))).resolves.toBeNull();
    await expect(claim(retryAt)).resolves.not.toBeNull();

    const [row] = await db
      .select()
      .from(modelPriceSync)
      .where(eq(modelPriceSync.provider, provider));
    expect(row?.lastError).toBe("fetch failed");
  });
});

describe("price book over Postgres", () => {
  it("fetches once across instances and concurrent lookups", async () => {
    let release = () => {
      // Replaced below.
    };
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchCatalogue = vi.fn<CatalogueFetcher>(
      async (): Promise<CatalogueFetchResult> => {
        await gate;
        return {
          status: "ok",
          etag: 'W/"v1"',
          models: { "model-a": pricing(4) },
          rejected: [],
          raw: {},
        };
      },
    );
    // Three "server instances": separate memory, one database.
    const instances = Array.from({ length: 3 }, () =>
      createPriceBook({
        provider,
        store,
        fetchCatalogue,
        snapshot: null,
        logger: silent,
      }),
    );

    // Cold and empty: every lookup wants a refresh; none waits for it.
    const lookups = await Promise.all(
      instances.flatMap((book) =>
        Array.from({ length: 10 }, () => book.getPrice("model-a")),
      ),
    );
    expect(lookups.every((quote) => quote === null)).toBe(true);
    // Explicit refreshes on every instance while the first fetch is held.
    const pending = Promise.all(instances.map((book) => book.refresh()));
    release();
    const outcomes = await pending;
    await vi.waitFor(async () => {
      const { sync } = await store.load(provider);
      expect(sync?.etag).toBe('W/"v1"');
    });

    expect(fetchCatalogue).toHaveBeenCalledTimes(1);
    // At most the instance already fetching reports the update; the others
    // found the lease taken or the data fresh.
    expect(
      outcomes.filter((outcome) => outcome.status !== "skipped").length,
    ).toBeLessThanOrEqual(1);

    // The instance that refreshed reloads itself; another picks the row up
    // from Postgres on its next load.
    const fresh = createPriceBook({
      provider,
      store,
      fetchCatalogue,
      snapshot: null,
      logger: silent,
    });
    await expect(fresh.getPrice("model-a")).resolves.toMatchObject({
      origin: "database",
      pricing: pricing(4),
      source: "models.dev",
    });
    expect(fetchCatalogue).toHaveBeenCalledTimes(1);
  });
});
