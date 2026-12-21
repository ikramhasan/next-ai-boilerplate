import { describe, expect, it } from "vitest";
import { expectedProduct, productProblems } from "./catalogue";
import {
  BILLING_INTERVALS,
  catalogueProducts,
  externalIdOf,
  isUpgrade,
  monthlyRecurringCents,
  PLAN_IDS,
  PLANS,
  type PlanChoice,
  planOfExternalId,
} from "./plans";

const every: PlanChoice[] = PLAN_IDS.flatMap((plan) =>
  BILLING_INTERVALS.map((interval) => ({ plan, interval })),
);

describe("the plans", () => {
  it("are $20, $100 and $200 a month", () => {
    expect(PLAN_IDS.map((id) => PLANS[id].priceCents.month)).toEqual([
      2000, 10_000, 20_000,
    ]);
  });

  it("are worth their monthly price, or a twelfth of the yearly one, a month", () => {
    expect(monthlyRecurringCents({ plan: "plus", interval: "month" })).toBe(
      2000,
    );
    expect(monthlyRecurringCents({ plan: "plus", interval: "year" })).toBe(
      1667,
    );
    expect(monthlyRecurringCents({ plan: "max", interval: "year" })).toBe(
      16_667,
    );
  });

  it("cost ten months for a year: two months free", () => {
    for (const id of PLAN_IDS) {
      expect(PLANS[id].priceCents.year).toBe(PLANS[id].priceCents.month * 10);
    }
  });

  it("grant a credit for every cent of the monthly price", () => {
    for (const id of PLAN_IDS) {
      expect(PLANS[id].creditsPerMonth).toBe(PLANS[id].priceCents.month);
    }
  });

  it("are ranked by price", () => {
    const ranked = [...PLAN_IDS].sort((a, b) => PLANS[a].rank - PLANS[b].rank);
    expect(ranked).toEqual(
      [...PLAN_IDS].sort(
        (a, b) => PLANS[a].priceCents.month - PLANS[b].priceCents.month,
      ),
    );
    expect(new Set(PLAN_IDS.map((id) => PLANS[id].rank)).size).toBe(
      PLAN_IDS.length,
    );
  });
});

describe("the catalogue", () => {
  it("has one product per plan and interval, each with its own key", () => {
    const products = catalogueProducts();
    expect(products.filter((product) => product.current)).toHaveLength(6);
    expect(new Set(products.map((product) => product.externalId)).size).toBe(
      products.length,
    );
  });

  it("maps a product's key back to its plan", () => {
    for (const choice of every) {
      expect(planOfExternalId(externalIdOf(choice))).toEqual(choice);
    }
    expect(planOfExternalId("something-else")).toBeNull();
    expect(planOfExternalId(null)).toBeNull();
    expect(planOfExternalId("")).toBeNull();
  });

  it("accepts the product it describes and nothing else", () => {
    for (const choice of every) {
      const product = { ...expectedProduct(choice), status: "active" };
      expect(productProblems(product, choice)).toEqual([]);
      expect(
        productProblems({ ...product, price: product.price + 1 }, choice),
      ).toHaveLength(1);
      expect(
        productProblems({ ...product, currency: "EUR" }, choice),
      ).toHaveLength(1);
      expect(
        productProblems({ ...product, billing_type: "onetime" }, choice),
      ).toHaveLength(1);
      expect(
        productProblems({ ...product, status: "archived" }, choice),
      ).toHaveLength(1);
    }
    // A monthly product is not the yearly plan, even at the right price.
    expect(
      productProblems(
        {
          ...expectedProduct({ plan: "plus", interval: "year" }),
          billing_period: "every-month",
        },
        { plan: "plus", interval: "year" },
      ),
    ).toHaveLength(1);
  });
});

describe("isUpgrade", () => {
  const key = (choice: PlanChoice) => `${choice.plan}/${choice.interval}`;

  it("is every move that neither lowers the plan nor shortens the term", () => {
    const upgrades = every.flatMap((from) =>
      every
        .filter((to) => isUpgrade(from, to))
        .map((to) => `${key(from)} > ${key(to)}`),
    );
    expect(upgrades).toEqual([
      "plus/month > plus/year",
      "plus/month > pro/month",
      "plus/month > pro/year",
      "plus/month > max/month",
      "plus/month > max/year",
      "plus/year > pro/year",
      "plus/year > max/year",
      "pro/month > pro/year",
      "pro/month > max/month",
      "pro/month > max/year",
      "pro/year > max/year",
      "max/month > max/year",
    ]);
  });

  it("is never both ways, and never a move to the same plan", () => {
    for (const from of every) {
      expect(isUpgrade(from, from)).toBe(false);
      for (const to of every) {
        expect(isUpgrade(from, to) && isUpgrade(to, from)).toBe(false);
      }
    }
  });
});
