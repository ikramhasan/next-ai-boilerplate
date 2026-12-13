/*
 * pnpm prices:sync [--force] [--fixture]
 *
 * Fetch models.dev's catalogue and rewrite the committed price snapshot
 * (src/lib/ai/pricing/snapshot.json), the last-resort fallback when neither
 * memory nor Postgres has a price. Prints what changed.
 *
 * - Conditional: sends the snapshot's ETag, so an unchanged catalogue costs
 *   an empty 304 and leaves the file alone.
 * - Guarded: a new price more than 10x away from the snapshot's (or zero,
 *   or a removed tier) is refused, the old price kept, and the script exits
 *   with status 1. `--force` accepts everything after you have checked it.
 * - `--fixture` also saves the raw Anthropic entry used by the unit tests.
 *
 * Runs on plain Node (type stripping), so everything it imports must avoid
 * `@/` aliases, `server-only` and `src/env.ts`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fetchAnthropicCatalogue } from "../src/lib/ai/pricing/fetch-catalogue.mts";
import {
  describePriceChanges,
  guardPriceUpdate,
} from "../src/lib/ai/pricing/sanity.mts";
import {
  MODELS_DEV_SOURCE,
  type ModelPricing,
  PROVIDER,
  type PriceSnapshotFile,
  priceSnapshotFileSchema,
} from "../src/lib/ai/pricing/schema.mts";

const SNAPSHOT_PATH = fileURLToPath(
  new URL("../src/lib/ai/pricing/snapshot.json", import.meta.url),
);
const FIXTURE_PATH = fileURLToPath(
  new URL(
    "../src/lib/ai/pricing/fixtures/models-dev-anthropic.json",
    import.meta.url,
  ),
);

const force = process.argv.includes("--force");
const writeFixture = process.argv.includes("--fixture");

function readSnapshot(): PriceSnapshotFile | null {
  if (!existsSync(SNAPSHOT_PATH)) {
    return null;
  }
  const parsed = priceSnapshotFileSchema.safeParse(
    JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")),
  );
  if (!parsed.success) {
    throw new Error(
      "snapshot.json does not validate; fix or delete it before syncing.",
    );
  }
  return parsed.data;
}

function sortModels(
  models: Record<string, ModelPricing>,
): Record<string, ModelPricing> {
  return Object.fromEntries(
    Object.entries(models).sort(([a], [b]) => a.localeCompare(b)),
  );
}

function writeJson(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

async function main() {
  const previous = readSnapshot();
  // `--fixture` needs the body, so it skips the conditional request.
  const etag = writeFixture ? null : (previous?.etag ?? null);
  console.info(
    `Fetching ${MODELS_DEV_SOURCE}${etag ? ` (If-None-Match: ${etag})` : ""}...`,
  );
  const result = await fetchAnthropicCatalogue({ etag });

  if (result.status === "not-modified") {
    console.info("No changes: 304 Not Modified. snapshot.json left as is.");
    return;
  }

  if (writeFixture) {
    writeJson(FIXTURE_PATH, result.raw);
    console.info(`Wrote ${FIXTURE_PATH}`);
  }

  for (const invalid of result.rejected) {
    console.warn(
      `! skipped invalid entry ${invalid.modelId}: ${invalid.reason}`,
    );
  }

  const before = previous?.models ?? {};
  const guard = force
    ? { accepted: result.models, rejected: [] }
    : guardPriceUpdate(before, result.models);
  for (const rejection of guard.rejected) {
    console.warn(
      `! refused ${rejection.modelId}: ${rejection.reason} (old price kept; rerun with --force to accept)`,
    );
  }

  // Models upstream stopped listing keep their last price.
  const models = sortModels({ ...before, ...guard.accepted });
  const changes = describePriceChanges(before, models);
  const next: PriceSnapshotFile = {
    provider: PROVIDER,
    source: MODELS_DEV_SOURCE,
    // Without an ETag the next run refetches and re-checks refused prices.
    etag: guard.rejected.length > 0 ? null : result.etag,
    fetchedAt: new Date().toISOString(),
    models,
  };
  writeJson(SNAPSHOT_PATH, next);

  if (changes.length === 0) {
    console.info("No price changes. Updated the ETag and fetch time.");
  } else {
    console.info(`${changes.length} change(s):`);
    for (const line of changes) {
      console.info(`  ${line}`);
    }
  }
  console.info(
    `Wrote ${Object.keys(models).length} models to ${SNAPSHOT_PATH}`,
  );
  if (guard.rejected.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
