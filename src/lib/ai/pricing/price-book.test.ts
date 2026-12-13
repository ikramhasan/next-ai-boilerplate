// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { CatalogueFetchResult } from "./fetch-catalogue.mts";
import {
  type CatalogueFetcher,
  createPriceBook,
  type PriceLogger,
  type PriceStore,
  type StoredPrice,
} from "./price-book.ts";
import type { ModelPricing, PriceSnapshotFile } from "./schema.mts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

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

const snapshot: PriceSnapshotFile = {
  provider: "anthropic",
  source: "models.dev",
  etag: 'W/"snap"',
  fetchedAt: "2026-12-01T00:00:00.000Z",
  models: {
    "claude-opus-5-5": pricing(3),
    "claude-haiku-5-5": pricing(0.1),
  },
};

/** An in-memory `PriceStore` with the same lease rules as Postgres. */
class FakeStore implements PriceStore {
  rows = new Map<string, StoredPrice>();
  sync: {
    etag: string | null;
    checkedAt: Date | null;
    leaseUntil: Date | null;
    lastError: string | null;
  } | null = null;
  down = false;
  hang = false;
  loads = 0;

  private check() {
    if (this.down) {
      throw new Error("connect ECONNREFUSED 127.0.0.1:54329");
    }
  }

  load() {
    this.loads += 1;
    if (this.hang) {
      return new Promise<never>(() => {
        // Never settles: a database that accepts and stalls.
      });
    }
    this.check();
    return Promise.resolve({
      prices: [...this.rows.values()],
      sync: this.sync
        ? { etag: this.sync.etag, checkedAt: this.sync.checkedAt }
        : null,
    });
  }

  claimRefresh(
    _provider: string,
    options: { dueBefore: Date; leaseUntil: Date; now: Date },
  ) {
    this.check();
    this.sync ??= {
      etag: null,
      checkedAt: null,
      leaseUntil: null,
      lastError: null,
    };
    const leaseFree =
      !this.sync.leaseUntil || this.sync.leaseUntil <= options.now;
    const due =
      !this.sync.checkedAt || this.sync.checkedAt <= options.dueBefore;
    if (!(leaseFree && due)) {
      return Promise.resolve(null);
    }
    this.sync.leaseUntil = options.leaseUntil;
    return Promise.resolve({ etag: this.sync.etag });
  }

  completeRefresh(
    _provider: string,
    result: Parameters<PriceStore["completeRefresh"]>[1],
  ) {
    this.check();
    if (result.fetched) {
      for (const [modelId, value] of Object.entries(result.fetched.prices)) {
        this.rows.set(modelId, {
          modelId,
          pricing: value,
          source: result.fetched.source,
          fetchedAt: result.checkedAt,
        });
      }
    }
    this.sync = {
      etag: result.fetched ? result.fetched.etag : (this.sync?.etag ?? null),
      checkedAt: result.checkedAt,
      leaseUntil: null,
      lastError: null,
    };
    return Promise.resolve();
  }

  failRefresh(_provider: string, failure: { error: string; retryAt: Date }) {
    this.check();
    if (this.sync) {
      this.sync.lastError = failure.error;
      this.sync.leaseUntil = failure.retryAt;
    }
    return Promise.resolve();
  }

  seed(modelId: string, value: unknown, checkedAt: Date) {
    this.rows.set(modelId, {
      modelId,
      pricing: value,
      source: "models.dev",
      fetchedAt: checkedAt,
    });
    this.sync = {
      etag: 'W/"db"',
      checkedAt,
      leaseUntil: null,
      lastError: null,
    };
  }
}

function setup(
  options: {
    snapshot?: PriceSnapshotFile | null;
    fetch?: CatalogueFetcher;
  } = {},
) {
  let clock = new Date("2026-12-14T12:00:00.000Z").getTime();
  const store = new FakeStore();
  const fetchCatalogue = vi.fn<CatalogueFetcher>(
    options.fetch ??
      (() => Promise.resolve({ status: "not-modified", etag: 'W/"db"' })),
  );
  const logger = {
    info: vi.fn<PriceLogger["info"]>(),
    warn: vi.fn<PriceLogger["warn"]>(),
    error: vi.fn<PriceLogger["error"]>(),
  };
  const book = createPriceBook({
    store,
    fetchCatalogue,
    snapshot: options.snapshot === undefined ? snapshot : options.snapshot,
    now: () => new Date(clock),
    logger,
    dbTimeoutMs: 20,
  });
  return {
    book,
    store,
    fetchCatalogue,
    logger,
    now: () => new Date(clock),
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

function ok(models: Record<string, ModelPricing>, etag = 'W/"new"') {
  return (): Promise<CatalogueFetchResult> =>
    Promise.resolve({ status: "ok", etag, models, rejected: [], raw: {} });
}

describe("price book layers", () => {
  it("serves database rows first, then the snapshot, then null", async () => {
    const { book, store, now } = setup();
    store.seed("claude-opus-5-5", pricing(4), now());

    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "database",
      pricing: pricing(4),
      source: "models.dev",
      fetchedAt: "2026-12-14T12:00:00.000Z",
    });
    // Not in the database: the snapshot answers.
    await expect(book.getPrice("claude-haiku-5-5")).resolves.toMatchObject({
      origin: "snapshot",
      pricing: pricing(0.1),
      fetchedAt: "2026-12-01T00:00:00.000Z",
    });
    await expect(book.getPrice("claude-unknown")).resolves.toBeNull();
  });

  it("keeps the database copy in memory for an hour", async () => {
    const { book, store, now, advance } = setup();
    store.seed("claude-opus-5-5", pricing(4), now());

    await book.getPrice("claude-opus-5-5");
    await book.getPrice("claude-opus-5-5");
    advance(HOUR - 1);
    await book.getPrice("claude-opus-5-5");
    expect(store.loads).toBe(1);

    // Stale: served at once while a reload runs behind it.
    store.seed("claude-opus-5-5", pricing(5), now());
    advance(1);
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      pricing: pricing(4),
    });
    await vi.waitFor(() => expect(store.loads).toBe(2));
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      pricing: pricing(5),
    });
  });

  it("falls back to the snapshot when the database is down", async () => {
    const { book, store, fetchCatalogue, logger } = setup();
    store.down = true;

    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "snapshot",
      pricing: pricing(3),
    });
    // No database means no lease, so nothing is fetched.
    expect(fetchCatalogue).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "database unavailable; using the price snapshot",
      expect.any(Error),
    );
  });

  it("does not wait long for a database that hangs", async () => {
    const { book, store } = setup();
    store.hang = true;
    const started = Date.now();
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "snapshot",
    });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("returns null when the database is down and there is no snapshot", async () => {
    const { book, store } = setup({ snapshot: null });
    store.down = true;
    await expect(book.getPrice("claude-opus-5-5")).resolves.toBeNull();
  });

  it("keeps serving cached prices when a later reload fails", async () => {
    const { book, store, now, advance } = setup();
    store.seed("claude-opus-5-5", pricing(4), now());
    await book.getPrice("claude-opus-5-5");

    store.down = true;
    advance(2 * HOUR);
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "database",
      pricing: pricing(4),
    });
  });

  it("ignores a stored price that does not validate", async () => {
    const { book, store, now, logger } = setup();
    store.seed("claude-opus-5-5", { standard: { input: "free" } }, now());
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "snapshot",
    });
    expect(logger.warn).toHaveBeenCalledWith(
      "ignoring invalid stored price for claude-opus-5-5",
    );
  });
});

describe("price book refresh", () => {
  it("refreshes in the background once the last check is a day old", async () => {
    const { book, store, now, advance, fetchCatalogue } = setup({
      fetch: ok({ "claude-opus-5-5": pricing(5) }),
    });
    store.seed("claude-opus-5-5", pricing(4), now());
    advance(DAY);

    // The lookup answers with what it has; it does not wait for models.dev.
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      pricing: pricing(4),
    });
    await vi.waitFor(() => expect(store.sync?.etag).toBe('W/"new"'));
    expect(fetchCatalogue).toHaveBeenCalledWith('W/"db"');
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      pricing: pricing(5),
      origin: "database",
    });
  });

  it("does not refresh a fresh database", async () => {
    const { book, store, now, advance, fetchCatalogue } = setup();
    store.seed("claude-opus-5-5", pricing(4), now());
    advance(DAY - 1);
    await book.getPrice("claude-opus-5-5");
    await expect(book.refresh()).resolves.toEqual({ status: "skipped" });
    expect(fetchCatalogue).not.toHaveBeenCalled();
  });

  it("records a 304 as a successful check", async () => {
    const { book, store, now, advance } = setup();
    store.seed("claude-opus-5-5", pricing(4), now());
    advance(DAY);
    await expect(book.refresh()).resolves.toEqual({ status: "not-modified" });
    expect(store.sync).toMatchObject({
      etag: 'W/"db"',
      checkedAt: now(),
      leaseUntil: null,
    });
  });

  it("fetches once however many lookups arrive together", async () => {
    let release = () => {
      // Replaced below.
    };
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { book, store, fetchCatalogue } = setup({
      fetch: async () => {
        await gate;
        return {
          status: "ok",
          etag: 'W/"new"',
          models: { "claude-opus-5-5": pricing(5) },
          rejected: [],
          raw: {},
        };
      },
    });

    // Cold process, empty database: every lookup wants a refresh.
    const lookups = Array.from({ length: 20 }, () =>
      book.getPrice("claude-opus-5-5"),
    );
    const refreshes = Array.from({ length: 5 }, () =>
      book.refresh({ force: true }),
    );
    for (const quote of await Promise.all(lookups)) {
      expect(quote).toMatchObject({ origin: "snapshot" });
    }
    release();
    await Promise.all(refreshes);
    expect(fetchCatalogue).toHaveBeenCalledTimes(1);
    expect(store.loads).toBeLessThanOrEqual(3);
  });

  it("keeps serving and backs off when the network is down", async () => {
    const { book, store, now, advance, fetchCatalogue, logger } = setup({
      fetch: () => Promise.reject(new TypeError("fetch failed")),
    });
    store.seed("claude-opus-5-5", pricing(4), now());
    advance(DAY);

    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      origin: "database",
      pricing: pricing(4),
    });
    await vi.waitFor(() => expect(store.sync?.lastError).toBe("fetch failed"));
    expect(store.sync?.leaseUntil).toEqual(
      new Date(now().getTime() + 15 * 60_000),
    );
    expect(logger.error).toHaveBeenCalledWith(
      "price refresh failed",
      expect.any(TypeError),
    );

    // Within the backoff nothing is fetched again.
    advance(10 * 60_000);
    await expect(book.refresh({ force: true })).resolves.toEqual({
      status: "skipped",
    });
    advance(5 * 60_000);
    await expect(book.refresh({ force: true })).resolves.toMatchObject({
      status: "failed",
    });
    expect(fetchCatalogue).toHaveBeenCalledTimes(2);
  });

  it("refuses an implausible new price, keeps the old one and logs it", async () => {
    const { book, store, now, advance, logger } = setup({
      fetch: ok({
        "claude-opus-5-5": pricing(400),
        "claude-sonnet-5-5": pricing(2),
      }),
    });
    store.seed("claude-opus-5-5", pricing(4), now());
    advance(DAY);

    const outcome = await book.refresh();
    expect(outcome).toEqual({
      status: "updated",
      updated: ["claude-sonnet-5-5"],
      rejected: [
        {
          modelId: "claude-opus-5-5",
          reason: "standard.input changed from 4 to 400, more than 10x",
        },
      ],
      invalid: [],
    });
    await expect(book.getPrice("claude-opus-5-5")).resolves.toMatchObject({
      pricing: pricing(4),
    });
    await expect(book.getPrice("claude-sonnet-5-5")).resolves.toMatchObject({
      pricing: pricing(2),
      origin: "database",
    });
    expect(logger.warn).toHaveBeenCalledWith(
      "rejected new price for claude-opus-5-5: standard.input changed from 4 to 400, more than 10x; keeping the old price",
    );
    // No ETag stored, so the next check refetches and re-examines it.
    expect(store.sync?.etag).toBeNull();
  });

  it("guards a model's first stored price against the snapshot", async () => {
    const { book } = setup({
      fetch: ok({ "claude-haiku-5-5": pricing(0.001) }),
    });
    const outcome = await book.refresh({ force: true });
    expect(outcome).toMatchObject({
      status: "updated",
      updated: [],
      rejected: [{ modelId: "claude-haiku-5-5" }],
    });
  });

  it("reports a database failure while claiming without throwing", async () => {
    const { book, store, fetchCatalogue } = setup();
    store.down = true;
    await expect(book.refresh({ force: true })).resolves.toMatchObject({
      status: "failed",
    });
    expect(fetchCatalogue).not.toHaveBeenCalled();
  });
});
