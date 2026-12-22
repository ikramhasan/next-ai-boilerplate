import { describe, expect, it } from "vitest";
import { MODEL_IDS } from "../models.ts";
import anthropicSlice from "./fixtures/models-dev-anthropic.json";
import { parseAnthropicSlice, priceSnapshotFileSchema } from "./schema.mts";
import snapshot from "./snapshot.json";

// A deep copy we can break without touching the fixture.
function slice(): {
  id: string;
  models: Record<string, Record<string, unknown>>;
} {
  return structuredClone(anthropicSlice) as never;
}

describe("parseAnthropicSlice", () => {
  it("reads the real models.dev entry saved on 2026-12-22", () => {
    const { models, rejected } = parseAnthropicSlice(anthropicSlice);
    expect(rejected).toEqual([]);
    expect(Object.keys(models)).toHaveLength(18);

    expect(models["claude-opus-5-5"]).toEqual({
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
    });
    expect(models["claude-haiku-5-5"]?.standard.contextTiers).toEqual([
      {
        aboveInputTokens: 100_000,
        rates: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
      },
    ]);
    expect(models["claude-sonnet-5-5"]?.fast).toBeNull();
    // Every offered model is priced; 5.6 costs what 5.5 did.
    for (const id of MODEL_IDS) {
      expect(models[id]).toBeDefined();
    }
    for (const family of ["opus", "sonnet"]) {
      expect(models[`claude-${family}-5-6`]?.standard).toEqual(
        models[`claude-${family}-5-5`]?.standard,
      );
    }
    expect(models["claude-fable-5-2"]?.standard.input).toBe(8);
  });

  it("covers every model the app offers", () => {
    const { models } = parseAnthropicSlice(anthropicSlice);
    for (const id of MODEL_IDS) {
      expect(models[id], id).toBeDefined();
    }
  });

  it("ignores fields it does not know", () => {
    const data = slice();
    data.models["claude-opus-5-5"] = {
      ...data.models["claude-opus-5-5"],
      brandNewField: { anything: true },
      cost: {
        ...(data.models["claude-opus-5-5"]?.cost as object),
        context_over_2m: 99,
      },
    };
    const { models, rejected } = parseAnthropicSlice(data);
    expect(rejected).toEqual([]);
    expect(models["claude-opus-5-5"]?.standard.input).toBe(4);
  });

  it("rejects a model with a bad price and keeps the rest", () => {
    const data = slice();
    const cost = (id: string) =>
      data.models[id]?.cost as Record<string, unknown>;
    cost("claude-opus-5-5").input = 0;
    cost("claude-sonnet-5-5").output = -1;
    delete cost("claude-fable-5-2").cache_read;
    cost("claude-opus-4-8").input = "5";
    // A tier kind we do not understand must not price at the base rate.
    (cost("claude-haiku-5-5").tiers as { tier: { type: string } }[])[0] = {
      ...(cost("claude-haiku-5-5").tiers as object[])[0],
      tier: { type: "time-of-day" },
    } as never;

    const { models, rejected } = parseAnthropicSlice(data);
    expect(rejected.map((entry) => entry.modelId).sort()).toEqual([
      "claude-fable-5-2",
      "claude-haiku-5-5",
      "claude-opus-4-8",
      "claude-opus-5-5",
      "claude-sonnet-5-5",
    ]);
    expect(Object.keys(models)).toHaveLength(13);
  });

  it("throws when the provider entry itself is unusable", () => {
    expect(() => parseAnthropicSlice(undefined)).toThrow(/invalid/);
    expect(() => parseAnthropicSlice({ id: "anthropic", models: {} })).toThrow(
      /no usable models/,
    );
  });
});

describe("snapshot.json", () => {
  it("validates and covers every model the app offers", () => {
    const parsed = priceSnapshotFileSchema.parse(snapshot);
    for (const id of MODEL_IDS) {
      expect(parsed.models[id], id).toBeDefined();
    }
  });
});
