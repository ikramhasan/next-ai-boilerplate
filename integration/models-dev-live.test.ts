import { describe, expect, it } from "vitest";
import { MODEL_IDS } from "@/lib/ai/models";
import { fetchAnthropicCatalogue } from "@/lib/ai/pricing/fetch-catalogue.mts";

/*
 * Opt-in check against the real models.dev, to catch format changes:
 *
 *   MODELS_DEV_LIVE=1 pnpm test:integration integration/models-dev-live.test.ts
 *
 * Skipped otherwise, so the suite never depends on the network.
 */
declare global {
  interface ImportMetaEnv {
    /** Set to `1` to run this file against the real models.dev. */
    readonly MODELS_DEV_LIVE?: string;
  }
}

// Vitest exposes the process environment on `import.meta.env`.
const live = import.meta.env.MODELS_DEV_LIVE === "1";

describe.skipIf(!live)("models.dev (live)", () => {
  it("serves a parseable Anthropic entry and honours If-None-Match", async () => {
    const first = await fetchAnthropicCatalogue({ timeoutMs: 30_000 });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") {
      return;
    }
    expect(first.rejected).toEqual([]);
    for (const id of MODEL_IDS) {
      const price = first.models[id];
      expect(price, id).toBeDefined();
      expect(price?.standard.input).toBeGreaterThan(0);
    }
    expect(first.etag).toBeTruthy();

    const second = await fetchAnthropicCatalogue({
      etag: first.etag,
      timeoutMs: 30_000,
    });
    expect(second.status).toBe("not-modified");
  }, 60_000);
});
