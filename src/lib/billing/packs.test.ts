import { describe, expect, it } from "vitest";
import { packProductProblems } from "./catalogue";
import {
  CREDIT_PACKS,
  expectedPackProduct,
  externalIdOfPack,
  PACK_IDS,
  packOfExternalId,
  packRefundMicros,
} from "./packs";
import { PLANS } from "./plans";

const C = 1_000_000;

describe("credit packs", () => {
  it("are found by their product's external id, and nothing else is", () => {
    for (const id of PACK_IDS) {
      expect(packOfExternalId(externalIdOfPack(id))).toEqual(CREDIT_PACKS[id]);
    }
    expect(packOfExternalId("plus-monthly")).toBeNull();
    expect(packOfExternalId(null)).toBeNull();
    expect(packOfExternalId("")).toBeNull();
  });

  it("never cost less per credit than a plan", () => {
    const planRate = Math.min(
      ...Object.values(PLANS).map(
        (plan) => plan.priceCents.month / plan.creditsPerMonth,
      ),
    );
    for (const pack of Object.values(CREDIT_PACKS)) {
      expect(pack.priceCents / pack.credits).toBeGreaterThanOrEqual(planRate);
    }
  });

  it("are sold only on a matching one-time product", () => {
    const product = {
      ...expectedPackProduct("credits-5000"),
      status: "active",
    };
    expect(packProductProblems(product, "credits-5000")).toEqual([]);
    expect(packProductProblems(product, "credits-1000")).toHaveLength(1);
    expect(
      packProductProblems(
        { ...product, billing_type: "recurring" },
        "credits-5000",
      ),
    ).toEqual(["billing type is recurring, expected onetime"]);
    expect(
      packProductProblems({ ...product, status: "archived" }, "credits-5000"),
    ).toEqual(["status is archived, not active"]);
  });
});

describe("packRefundMicros", () => {
  const order = { creditMicros: 1000 * C, amountPaidCents: 1000 };

  it("takes nothing back from a payment that was not refunded", () => {
    expect(
      packRefundMicros({ ...order, paymentStatus: "paid", refundedCents: 0 }),
    ).toBe(0);
  });

  it("takes everything back from a full refund", () => {
    expect(
      packRefundMicros({
        ...order,
        paymentStatus: "refunded",
        refundedCents: 1000,
      }),
    ).toBe(1000 * C);
    // Whatever the amounts say.
    expect(
      packRefundMicros({
        ...order,
        paymentStatus: "refunded",
        refundedCents: 0,
      }),
    ).toBe(1000 * C);
  });

  it("takes back the refunded share of a partial refund, rounded up", () => {
    expect(
      packRefundMicros({
        ...order,
        paymentStatus: "partially_refunded",
        refundedCents: 250,
      }),
    ).toBe(250 * C);
    expect(
      packRefundMicros({
        creditMicros: 1000 * C,
        amountPaidCents: 1100, // tax included
        paymentStatus: "partially_refunded",
        refundedCents: 1,
      }),
    ).toBe(Math.ceil((1000 * C) / 1100));
  });

  it("never takes back more than the pack added", () => {
    expect(
      packRefundMicros({
        ...order,
        paymentStatus: "partially_refunded",
        refundedCents: 5000,
      }),
    ).toBe(1000 * C);
  });
});
