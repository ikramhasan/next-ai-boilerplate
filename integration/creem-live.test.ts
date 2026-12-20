import { describe, expect, it } from "vitest";
import { env } from "@/env";
import { packProductProblems, productProblems } from "@/lib/billing/catalogue";
import { createCreemBackend } from "@/lib/billing/creem-backend";
import { BillingUpstreamError } from "@/lib/billing/errors";
import { CREEM_TEST_KEY_PREFIX } from "@/lib/billing/limits";
import { externalIdOfPack, PACK_IDS } from "@/lib/billing/packs";
import { catalogueProducts } from "@/lib/billing/plans";

/*
 * Opt-in contract test against the real Creem test API, the tripwire for
 * the parts of its API the app depends on (the shapes in
 * `creem-schemas.ts` were taken from it, and it does not promise to keep
 * them):
 *
 *   CREEM_LIVE=1 pnpm test:integration integration/creem-live.test.ts
 *
 * Needs a test-mode CREEM_API_KEY (in `.env.local`) whose store has the
 * plans' and credit packs' products (`pnpm billing:provision`); skipped
 * otherwise, so the
 * suite never depends on the network. Reads only, and never runs with a
 * live key. Run it before a release.
 */
declare global {
  interface ImportMetaEnv {
    /** Set to `1` to run this file against the real Creem test API. */
    readonly CREEM_LIVE?: string;
  }
}

const apiKey = env.CREEM_API_KEY ?? "";
const live =
  import.meta.env.CREEM_LIVE === "1" &&
  apiKey.startsWith(CREEM_TEST_KEY_PREFIX);

describe.skipIf(!live)("Creem (live test API)", () => {
  const backend = createCreemBackend({ apiKey });

  it("has every plan's product, as the code describes it", async () => {
    for (const product of catalogueProducts().filter((item) => item.current)) {
      const found = await backend.findProduct(product.externalId);
      expect(found, product.externalId).not.toBeNull();
      expect(
        found ? productProblems(found, product) : [],
        product.externalId,
      ).toEqual([]);
    }
  }, 60_000);

  it("has every credit pack's product, as the code describes it", async () => {
    for (const pack of PACK_IDS) {
      const found = await backend.findProduct(externalIdOfPack(pack));
      expect(found, pack).not.toBeNull();
      expect(found ? packProductProblems(found, pack) : [], pack).toEqual([]);
    }
  }, 60_000);

  it("answers null for what it does not know", async () => {
    expect(await backend.findProduct("no-such-product-key")).toBeNull();
    expect(await backend.getPayment("tran_doesnotexist")).toBeNull();
    expect(await backend.getSubscription("sub_doesnotexist")).toBeNull();
    expect(await backend.getCheckout("ch_doesnotexist")).toBeNull();
  }, 60_000);

  it("lists subscriptions in the shape the sweep reads", async () => {
    const page = await backend.listSubscriptions(1);
    expect(Array.isArray(page.items)).toBe(true);
    // Every subscription of a plan's product must be readable: an
    // unreadable one would be invisible to the daily sweep.
    expect(page.skipped).toBe(0);
    for (const item of page.items) {
      expect(item.id).toMatch(/^sub_/);
      expect(item.currentPeriodEnd > item.currentPeriodStart).toBe(true);
      // A listed subscription reads the same when fetched by id.
      const one = await backend.getSubscription(item.id);
      expect(one).toMatchObject({
        id: item.id,
        externalId: item.externalId,
        customerId: item.customerId,
        userId: item.userId,
      });
    }
  }, 120_000);

  it("refuses a change to a subscription that does not exist, as an error we can read", async () => {
    const error = await backend
      .resume("sub_doesnotexist")
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(BillingUpstreamError);
    expect(error).toMatchObject({ retryable: false });
    expect((error as BillingUpstreamError).status).toBeGreaterThanOrEqual(400);
    expect((error as BillingUpstreamError).status).toBeLessThan(500);
    expect((error as Error).message).not.toContain(apiKey);
  }, 60_000);
});
