import { log } from "@/lib/log";
import type { CatalogueFetchResult } from "./fetch-catalogue.mts";
import { guardPriceUpdate, type PriceRejection } from "./sanity.mts";
import {
  MODELS_DEV_SOURCE,
  type ModelPricing,
  modelPricingSchema,
  PROVIDER,
  type PriceSnapshotFile,
  type SchemaRejection,
} from "./schema.mts";

/*
 * Layered price lookup. For a model id, in order:
 *
 *   (a) this process's in-memory copy of the database rows, fresh for an
 *       hour; when stale it is still served while a reload runs behind it;
 *   (b) the Postgres rows (`model_price`), loaded into (a). When the last
 *       successful check of models.dev is older than a day, a refresh starts
 *       in the background;
 *   (c) the snapshot committed to the repo (`snapshot.json`);
 *   (d) null: price unknown.
 *
 * `getPrice` never throws and never waits on models.dev. The only wait is the
 * first database read in a process (bounded by `dbTimeoutMs`); after that,
 * stale data is served while fresh data loads.
 *
 * Refreshes are single-flight twice over: one promise per process, and a
 * lease row in Postgres (`model_price_sync.lease_until`) claimed with a
 * conditional UPDATE, so several instances never fetch at once. While the
 * database is unreachable nothing is fetched at all and the snapshot serves.
 *
 * This file is dependency-injected and free of server-only imports so the
 * layering can be unit tested; `prices.ts` wires it to the real database.
 */

export interface StoredPrice {
  modelId: string;
  /** Unvalidated JSON from the database; checked before use. */
  pricing: unknown;
  source: string;
  fetchedAt: Date;
}

interface PriceSyncState {
  etag: string | null;
  checkedAt: Date | null;
}

export interface PriceStore {
  load(provider: string): Promise<{
    prices: StoredPrice[];
    sync: PriceSyncState | null;
  }>;
  /**
   * Atomically take the refresh lease if it is free and the last check is
   * at or before `dueBefore`. Returns the stored ETag, or null when another
   * instance holds the lease or no refresh is due.
   */
  claimRefresh(
    provider: string,
    options: { source: string; dueBefore: Date; leaseUntil: Date; now: Date },
  ): Promise<{ etag: string | null } | null>;
  /** Store accepted prices (if any), record the check, release the lease. */
  completeRefresh(
    provider: string,
    result: {
      checkedAt: Date;
      /** Null for a 304. */
      fetched: {
        etag: string | null;
        source: string;
        prices: Record<string, ModelPricing>;
      } | null;
    },
  ): Promise<void>;
  /** Record a failure and hold the lease until `retryAt` as a backoff. */
  failRefresh(
    provider: string,
    failure: { error: string; at: Date; retryAt: Date },
  ): Promise<void>;
}

export type CatalogueFetcher = (
  etag: string | null,
) => Promise<CatalogueFetchResult>;

export interface PriceLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}

export interface PriceBookOptions {
  store: PriceStore;
  fetchCatalogue: CatalogueFetcher;
  /** The committed snapshot, or null if it failed to validate. */
  snapshot: PriceSnapshotFile | null;
  /** Row key in the store. Tests use a unique name; the app uses the default. */
  provider?: string;
  now?: () => Date;
  logger?: PriceLogger;
  /** How long the in-memory copy counts as fresh. */
  memoryTtlMs?: number;
  /** After a failed database read, how soon to try again. */
  dbRetryMs?: number;
  /** Longest wait for the first database read in a process. */
  dbTimeoutMs?: number;
  /** A refresh is due this long after the last successful check. */
  refreshAfterMs?: number;
  /** Longest a refresh may hold the lease. */
  leaseMs?: number;
  /** After a failed refresh, wait this long before the next attempt. */
  retryAfterMs?: number;
}

/** Where a price came from. Store it with the usage it priced. */
export interface PriceQuote {
  provider: string;
  modelId: string;
  pricing: ModelPricing;
  /** Upstream, e.g. `models.dev`. */
  source: string;
  /** `database` (refreshed from upstream) or the committed `snapshot`. */
  origin: "database" | "snapshot";
  /** When `source` published this price to us, ISO 8601. */
  fetchedAt: string;
}

type RefreshOutcome =
  | { status: "skipped" }
  | { status: "not-modified" }
  | {
      status: "updated";
      updated: string[];
      /** Refused by the sanity guard; old prices kept. */
      rejected: PriceRejection[];
      /** Skipped because the upstream entry did not validate. */
      invalid: SchemaRejection[];
    }
  | { status: "failed"; error: string };

export interface PriceBook {
  /** Never throws. Null means the price is unknown. */
  getPrice(modelId: string): Promise<PriceQuote | null>;
  /**
   * Run a refresh now and wait for it. Still respects the lease, so it may
   * be skipped. `force` ignores the one-day freshness rule.
   */
  refresh(options?: { force?: boolean }): Promise<RefreshOutcome>;
}

interface MemoryState {
  prices: Map<
    string,
    { pricing: ModelPricing; source: string; fetchedAt: Date }
  >;
  expiresAt: number;
}

const HOUR = 60 * 60 * 1000;

const consoleLogger: PriceLogger = {
  info: (message) => log.info(`[prices] ${message}`),
  warn: (message) => log.warn(`[prices] ${message}`),
  error: (message, error) => log.error(`[prices] ${message}`, error ?? ""),
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`timed out after ${ms} ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function createPriceBook(options: PriceBookOptions): PriceBook {
  const {
    store,
    fetchCatalogue,
    snapshot,
    provider = PROVIDER,
    now = () => new Date(),
    logger = consoleLogger,
    memoryTtlMs = HOUR,
    dbRetryMs = 60_000,
    dbTimeoutMs = 2000,
    refreshAfterMs = 24 * HOUR,
    leaseMs = 2 * 60_000,
    retryAfterMs = 15 * 60_000,
  } = options;

  let memory: MemoryState | null = null;
  let reloading: Promise<MemoryState> | null = null;
  let refreshing: Promise<RefreshOutcome> | null = null;

  function snapshotQuote(modelId: string): PriceQuote | null {
    const pricing = snapshot?.models[modelId];
    if (!(snapshot && pricing)) {
      return null;
    }
    return {
      provider,
      modelId,
      pricing,
      source: snapshot.source,
      origin: "snapshot",
      fetchedAt: snapshot.fetchedAt,
    };
  }

  async function loadFromDatabase(): Promise<MemoryState> {
    const { prices, sync } = await store.load(provider);
    const map: MemoryState["prices"] = new Map();
    for (const row of prices) {
      const parsed = modelPricingSchema.safeParse(row.pricing);
      if (parsed.success) {
        map.set(row.modelId, {
          pricing: parsed.data,
          source: row.source,
          fetchedAt: row.fetchedAt,
        });
      } else {
        logger.warn(`ignoring invalid stored price for ${row.modelId}`);
      }
    }
    const state: MemoryState = {
      prices: map,
      expiresAt: now().getTime() + memoryTtlMs,
    };
    memory = state;
    const checkedAt = sync?.checkedAt?.getTime() ?? 0;
    if (now().getTime() - checkedAt >= refreshAfterMs) {
      // Fire and forget: `refresh` never rejects.
      void refresh();
    }
    return state;
  }

  function reload(): Promise<MemoryState> {
    reloading ??= loadFromDatabase().finally(() => {
      reloading = null;
    });
    return reloading;
  }

  async function currentMemory(): Promise<MemoryState> {
    const state = memory;
    if (state && now().getTime() < state.expiresAt) {
      return state;
    }
    if (state) {
      // Serve stale data; reload behind it.
      reload().catch((error: unknown) => {
        logger.error("database reload failed; serving cached prices", error);
        state.expiresAt = now().getTime() + dbRetryMs;
      });
      return state;
    }
    try {
      return await withTimeout(reload(), dbTimeoutMs);
    } catch (error) {
      logger.error("database unavailable; using the price snapshot", error);
      const empty: MemoryState = {
        prices: new Map(),
        expiresAt: now().getTime() + dbRetryMs,
      };
      memory ??= empty;
      return memory;
    }
  }

  async function getPrice(modelId: string): Promise<PriceQuote | null> {
    try {
      const state = await currentMemory();
      const row = state.prices.get(modelId);
      if (row) {
        return {
          provider,
          modelId,
          pricing: row.pricing,
          source: row.source,
          origin: "database",
          fetchedAt: row.fetchedAt.toISOString(),
        };
      }
    } catch (error) {
      logger.error("price lookup failed; using the snapshot", error);
    }
    return snapshotQuote(modelId);
  }

  /** The prices to judge new ones against: stored rows, else the snapshot. */
  async function loadBaseline(): Promise<Record<string, ModelPricing>> {
    const { prices: rows } = await store.load(provider);
    const baseline: Record<string, ModelPricing> = { ...snapshot?.models };
    for (const row of rows) {
      const parsed = modelPricingSchema.safeParse(row.pricing);
      if (parsed.success) {
        baseline[row.modelId] = parsed.data;
      }
    }
    return baseline;
  }

  async function storeCatalogue(
    result: Extract<CatalogueFetchResult, { status: "ok" }>,
  ): Promise<RefreshOutcome> {
    const { accepted, rejected } = guardPriceUpdate(
      await loadBaseline(),
      result.models,
    );
    for (const rejection of rejected) {
      logger.warn(
        `rejected new price for ${rejection.modelId}: ${rejection.reason}; keeping the old price`,
      );
    }
    for (const invalid of result.rejected) {
      logger.warn(
        `models.dev entry for ${invalid.modelId} is invalid: ${invalid.reason}`,
      );
    }
    await store.completeRefresh(provider, {
      checkedAt: now(),
      fetched: {
        // Without the ETag the next check refetches in full, so a refused
        // price is re-examined (and re-logged) daily instead of being
        // hidden behind 304s until models.dev changes something else.
        etag: rejected.length > 0 ? null : result.etag,
        source: MODELS_DEV_SOURCE,
        prices: accepted,
      },
    });
    // Not `reload()`: an in-flight reload may have read the old rows.
    await loadFromDatabase().catch((error: unknown) => {
      logger.error("reload after refresh failed", error);
    });
    const updated = Object.keys(accepted).sort();
    logger.info(`refreshed ${updated.length} prices from ${MODELS_DEV_SOURCE}`);
    return { status: "updated", updated, rejected, invalid: result.rejected };
  }

  async function fetchAndStore(etag: string | null): Promise<RefreshOutcome> {
    try {
      const result = await fetchCatalogue(etag);
      if (result.status === "ok") {
        return await storeCatalogue(result);
      }
      await store.completeRefresh(provider, {
        checkedAt: now(),
        fetched: null,
      });
      return { status: "not-modified" };
    } catch (error) {
      logger.error("price refresh failed", error);
      const at = now();
      await store
        .failRefresh(provider, {
          error: errorMessage(error),
          at,
          retryAt: new Date(at.getTime() + retryAfterMs),
        })
        .catch((storeError: unknown) => {
          logger.error("could not record the refresh failure", storeError);
        });
      return { status: "failed", error: errorMessage(error) };
    }
  }

  async function runRefresh(force: boolean): Promise<RefreshOutcome> {
    const started = now();
    let claim: { etag: string | null } | null;
    try {
      claim = await store.claimRefresh(provider, {
        source: MODELS_DEV_SOURCE,
        dueBefore: force
          ? started
          : new Date(started.getTime() - refreshAfterMs),
        leaseUntil: new Date(started.getTime() + leaseMs),
        now: started,
      });
    } catch (error) {
      logger.error("could not claim the refresh lease", error);
      return { status: "failed", error: errorMessage(error) };
    }
    return claim ? fetchAndStore(claim.etag) : { status: "skipped" };
  }

  function refresh(refreshOptions?: {
    force?: boolean;
  }): Promise<RefreshOutcome> {
    refreshing ??= runRefresh(refreshOptions?.force ?? false).finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  return { getPrice, refresh };
}
