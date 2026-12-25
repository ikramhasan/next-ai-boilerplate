import { describe, expect, it } from "vitest";
import {
  choiceForPack,
  DEFAULT_TOP_UP,
  expectedCents,
  isAllowedChoice,
  limitsFor,
  thresholdsFor,
  verdictOf,
} from "./auto-top-up";
import { autoPackProductProblems } from "./catalogue";
import {
  autoExternalIdOfPack,
  CREDIT_PACKS,
  expectedAutoPackProduct,
  isAutoPackProduct,
  PACK_IDS,
  packOfExternalId,
} from "./packs";

/* The pure rules of auto top-up. */

describe("what can be chosen", () => {
  it("always leaves room to clear the level and to pay the tax", () => {
    for (const pack of PACK_IDS) {
      const { credits, priceCents } = CREDIT_PACKS[pack];
      expect(thresholdsFor(pack).length).toBeGreaterThan(0);
      expect(limitsFor(pack).length).toBeGreaterThan(0);
      for (const level of thresholdsFor(pack)) {
        expect(level).toBeLessThanOrEqual(credits / 2);
      }
      for (const limit of limitsFor(pack)) {
        expect(limit).toBeGreaterThanOrEqual(priceCents * 2);
      }
      expect(isAllowedChoice(choiceForPack(DEFAULT_TOP_UP, pack))).toBe(true);
    }
    expect(isAllowedChoice(DEFAULT_TOP_UP)).toBe(true);
    expect(
      isAllowedChoice({
        pack: "credits-10000",
        threshold: 250,
        monthlyLimitCents: 5000,
      }),
    ).toBe(false);
  });
});

describe("what a purchase is expected to take", () => {
  it("adds the tax the last payment had, rounded up", () => {
    expect(expectedCents(1000, { priceCents: 0, paidCents: 0 })).toBe(1000);
    expect(expectedCents(1000, { priceCents: 1000, paidCents: 1000 })).toBe(
      1000,
    );
    expect(expectedCents(5000, { priceCents: 1000, paidCents: 1200 })).toBe(
      6000,
    );
    expect(expectedCents(1000, { priceCents: 3000, paidCents: 3625 })).toBe(
      1209,
    );
    // A payment smaller than the price (a discount) promises nothing.
    expect(expectedCents(1000, { priceCents: 1000, paidCents: 500 })).toBe(
      1000,
    );
  });
});

describe("what a failed charge means", () => {
  it("stops at a decline, forgets a dead card, waits out the store's trouble", () => {
    expect(verdictOf("card_declined")).toEqual({
      off: "declined",
      forgetCard: false,
    });
    expect(verdictOf("reattempt_limit")).toMatchObject({ off: "declined" });
    for (const code of [
      "consent_revoked",
      "card_unavailable",
      "card_do_not_retry",
    ]) {
      expect(verdictOf(code)).toEqual({ off: "card", forgetCard: true });
    }
    expect(verdictOf("saved_card_charges_unavailable")).toMatchObject({
      operator: true,
    });
    // Something new is never tried again and again on someone's card.
    expect(verdictOf("brand_new_reason")).toMatchObject({ off: "declined" });
    expect(verdictOf(null)).toMatchObject({ off: "declined" });
  });
});

describe("the products packs are bought on automatically", () => {
  it("are the same packs at the same price, told apart by their id", () => {
    for (const pack of PACK_IDS) {
      const externalId = autoExternalIdOfPack(pack);
      expect(packOfExternalId(externalId)?.id).toBe(pack);
      expect(isAutoPackProduct(externalId)).toBe(true);
      expect(isAutoPackProduct(pack)).toBe(false);
      const product = expectedAutoPackProduct(pack);
      expect(autoPackProductProblems(product, pack)).toEqual([]);
      expect(
        autoPackProductProblems({ ...product, top_ups_enabled: false }, pack),
      ).toHaveLength(1);
      expect(
        autoPackProductProblems({ ...product, price: 1 }, pack),
      ).toHaveLength(1);
    }
  });
});
