// @vitest-environment node
import { describe, expect, it } from "vitest";
import { describePriceChanges, guardPriceUpdate } from "./sanity.mts";
import type { ModelPricing } from "./schema.mts";

const opus: ModelPricing = {
  standard: {
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite: 5,
    contextTiers: [],
  },
  fast: {
    input: 8,
    output: 40,
    cacheRead: 0.4,
    cacheWrite: 10,
    contextTiers: [],
  },
};

const haiku: ModelPricing = {
  standard: {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    contextTiers: [
      {
        aboveInputTokens: 100_000,
        rates: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
      },
    ],
  },
  fast: null,
};

function withStandard(
  pricing: ModelPricing,
  changes: Partial<ModelPricing["standard"]>,
): ModelPricing {
  return { ...pricing, standard: { ...pricing.standard, ...changes } };
}

describe("guardPriceUpdate", () => {
  it("accepts normal changes and new models", () => {
    const next = withStandard(opus, { input: 5, output: 25 });
    const { accepted, rejected } = guardPriceUpdate(
      { "claude-opus-5-5": opus },
      { "claude-opus-5-5": next, "claude-haiku-5-5": haiku },
    );
    expect(rejected).toEqual([]);
    expect(accepted).toEqual({
      "claude-opus-5-5": next,
      "claude-haiku-5-5": haiku,
    });
  });

  it("accepts exactly 10x in either direction", () => {
    const { rejected } = guardPriceUpdate(
      { up: opus, down: opus },
      {
        up: withStandard(opus, { input: 40 }),
        down: withStandard(opus, { input: 0.4 }),
      },
    );
    expect(rejected).toEqual([]);
  });

  it("rejects more than 10x up or down and keeps the old price", () => {
    const { accepted, rejected } = guardPriceUpdate(
      { up: opus, down: opus, fine: opus },
      {
        up: withStandard(opus, { input: 40.01 }),
        // A per-token price pasted where per-million was expected.
        down: withStandard(opus, { output: 0.00002 }),
        fine: opus,
      },
    );
    expect(Object.keys(accepted)).toEqual(["fine"]);
    expect(rejected).toEqual([
      {
        modelId: "up",
        reason: "standard.input changed from 4 to 40.01, more than 10x",
      },
      {
        modelId: "down",
        reason: "standard.output changed from 20 to 0.00002, more than 10x",
      },
    ]);
  });

  it("rejects zero, negative and non-finite rates, even for new models", () => {
    const { accepted, rejected } = guardPriceUpdate(
      {},
      {
        zero: withStandard(opus, { cacheRead: 0 }),
        negative: withStandard(opus, { output: -20 }),
        nan: withStandard(opus, { input: Number.NaN }),
        infinite: withStandard(opus, { cacheWrite: Number.POSITIVE_INFINITY }),
      },
    );
    expect(accepted).toEqual({});
    expect(rejected.map((entry) => entry.reason)).toEqual([
      "standard.cacheRead is 0",
      "standard.output is -20",
      "standard.input is NaN",
      "standard.cacheWrite is Infinity",
    ]);
  });

  it("checks fast-mode and tier rates too", () => {
    const { rejected } = guardPriceUpdate(
      { opus, haiku },
      {
        opus: { ...opus, fast: { ...opus.fast, output: 800 } as never },
        haiku: {
          ...haiku,
          standard: {
            ...haiku.standard,
            contextTiers: [
              {
                aboveInputTokens: 100_000,
                rates: {
                  input: 0.01,
                  output: 2.5,
                  cacheRead: 0.05,
                  cacheWrite: 0.625,
                },
              },
            ],
          },
        },
      },
    );
    expect(rejected).toEqual([
      {
        modelId: "opus",
        reason: "fast.output changed from 40 to 800, more than 10x",
      },
      {
        modelId: "haiku",
        reason:
          "standard.tier>100000.input changed from 0.5 to 0.01, more than 10x",
      },
    ]);
  });

  it("rejects a removed tier or fast mode, which would undercharge", () => {
    const { rejected } = guardPriceUpdate(
      { opus, haiku },
      {
        opus: { ...opus, fast: null },
        haiku: withStandard(haiku, { contextTiers: [] }),
      },
    );
    expect(rejected).toEqual([
      { modelId: "opus", reason: "fast.input was removed (was 8)" },
      {
        modelId: "haiku",
        reason: "standard.tier>100000.input was removed (was 0.5)",
      },
    ]);
  });
});

describe("describePriceChanges", () => {
  it("lists new, dropped and changed rates", () => {
    expect(
      describePriceChanges(
        { opus, gone: haiku },
        { opus: withStandard(opus, { input: 5 }), haiku },
      ),
    ).toEqual([
      "- gone (no longer listed; old price kept)",
      "+ haiku (new)",
      "~ opus standard.input: 4 -> 5",
    ]);
    expect(describePriceChanges({ opus }, { opus })).toEqual([]);
  });
});
