import { describe, expect, it, vi } from "vitest";

/*
 * Tool prices: the configured list must be valid, and a charge is integer
 * maths rounded up. A paid operation is mocked in, as a provider would be
 * added.
 */

vi.mock("./tool-prices", async (original) => {
  const actual = await original<typeof import("./tool-prices")>();
  // The real list, plus paid operations as someone would add them.
  Object.assign(actual.TOOL_PRICES, {
    "acme.search": { label: "Acme", usdPerThousand: 5, unit: "request" },
    "acme.cheap": { label: "Cheap", usdPerThousand: 0.8, unit: "request" },
    "acme.tiny": {
      label: "Tiny",
      usdPerThousand: 0.000_001_5,
      unit: "request",
    },
  });
  return actual;
});

const {
  TOOL_PRICES,
  describeOperation,
  isPaid,
  pricePerThousandNanoUsd,
  toolChargeOf,
} = await import("./tool-prices");
type Op = Parameters<typeof toolChargeOf>[0];

describe("TOOL_PRICES", () => {
  it("lists valid prices, and TinyFish is free", () => {
    for (const operation of Object.keys(TOOL_PRICES) as Op[]) {
      expect(pricePerThousandNanoUsd(operation)).toBeGreaterThanOrEqual(0);
    }
    expect(isPaid("tinyfish.search")).toBe(false);
    expect(isPaid("tinyfish.fetch")).toBe(false);
    expect(toolChargeOf("tinyfish.fetch", 3, 7500)).toEqual({
      pricePerThousandNanoUsd: 0,
      costNanoUsd: 0,
      creditMicros: 0,
    });
  });
});

describe("describeOperation", () => {
  it("names configured operations and shows unknown ones as stored", () => {
    expect(describeOperation("tinyfish.fetch")).toEqual({
      label: "TinyFish Fetch",
      unit: "page",
    });
    expect(describeOperation("gone.search")).toEqual({
      label: "gone.search",
      unit: "request",
    });
  });
});

describe("toolChargeOf", () => {
  it("prices per 1,000 units and charges with the markup", () => {
    // $5 per 1,000 = $0.005 a search = 0.5 credits before markup.
    expect(toolChargeOf("acme.search" as Op, 1, 0)).toEqual({
      pricePerThousandNanoUsd: 5_000_000_000,
      costNanoUsd: 5_000_000,
      creditMicros: 500_000,
    });
    // Two searches at a 75% markup: $0.01 cost, 1.75 credits.
    expect(toolChargeOf("acme.search" as Op, 2, 7500)).toMatchObject({
      costNanoUsd: 10_000_000,
      creditMicros: 1_750_000,
    });
    expect(isPaid("acme.search" as Op)).toBe(true);
  });

  it("keeps decimal prices exact and rounds a fraction up", () => {
    expect(pricePerThousandNanoUsd("acme.cheap" as Op)).toBe(800_000_000);
    expect(toolChargeOf("acme.cheap" as Op, 1, 0).costNanoUsd).toBe(800_000);
    // 1.5 nano-dollars a request: one costs 2, and is charged 1 micro-credit.
    expect(toolChargeOf("acme.tiny" as Op, 1, 0)).toMatchObject({
      costNanoUsd: 2,
      creditMicros: 1,
    });
    expect(toolChargeOf("acme.tiny" as Op, 2, 0).costNanoUsd).toBe(3);
  });

  it("refuses nonsense units", () => {
    for (const units of [0, -1, 1.5, Number.NaN]) {
      expect(() => toolChargeOf("tinyfish.search", units, 0)).toThrow(
        RangeError,
      );
    }
  });
});
