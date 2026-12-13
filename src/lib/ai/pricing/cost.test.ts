// @vitest-environment node
import type { LanguageModelUsage } from "ai";
import { describe, expect, it } from "vitest";
import { calculateCost } from "./cost.ts";
import type { PriceQuote } from "./price-book.ts";
import type { ModelPricing } from "./schema.mts";

/*
 * Unit: nUSD (nano-dollars). One token at $X per million tokens costs
 * X * 1000 nUSD. So $4/MTok = 4,000 nUSD per token, $0.01/MTok = 10.
 * Every expected value below is worked out by hand in the comment above it.
 */

function quote(modelId: string, pricing: ModelPricing): PriceQuote {
  return {
    provider: "anthropic",
    modelId,
    pricing,
    source: "models.dev",
    origin: "database",
    fetchedAt: "2026-12-14T00:00:00.000Z",
  };
}

// Rates as published by models.dev on 2026-12-14.
const opus = quote("claude-opus-5-5", {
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

const haiku = quote("claude-haiku-5-5", {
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
});

const sonnet = quote("claude-sonnet-5-5", {
  standard: {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
    contextTiers: [],
  },
  fast: null,
});

function usage(
  noCache: number,
  cacheRead: number,
  cacheWrite: number,
  output: number,
  raw?: Record<string, unknown>,
) {
  return {
    inputTokens: noCache + cacheRead + cacheWrite,
    inputTokenDetails: {
      noCacheTokens: noCache,
      cacheReadTokens: cacheRead,
      cacheWriteTokens: cacheWrite,
    },
    outputTokens: output,
    outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
    totalTokens: noCache + cacheRead + cacheWrite + output,
    raw,
  };
}

describe("calculateCost", () => {
  it("prices every component of a standard call", () => {
    const result = calculateCost({
      modelId: "claude-opus-5-5",
      usage: {
        ...usage(1000, 2000, 500, 300, {
          cache_creation: {
            ephemeral_5m_input_tokens: 500,
            ephemeral_1h_input_tokens: 0,
          },
        }),
        outputTokenDetails: { textTokens: 180, reasoningTokens: 120 },
      },
      price: opus,
    });

    expect(result.tokens).toEqual({
      input: 3500,
      inputNoCache: 1000,
      cacheRead: 2000,
      cacheWrite: 500,
      cacheWrite5m: 500,
      cacheWrite1h: 0,
      output: 300,
      // Reported, not added: output_tokens already includes reasoning.
      reasoning: 120,
      total: 3800,
    });
    expect(result.cost).toEqual({
      unit: "nano-usd",
      // 1,000 x $4/MTok   = 1,000 x 4,000 = 4,000,000
      inputNoCache: 4_000_000,
      // 2,000 x $0.20/MTok = 2,000 x 200  =   400,000
      cacheRead: 400_000,
      // 500 x $5/MTok      = 500 x 5,000  = 2,500,000
      cacheWrite5m: 2_500_000,
      cacheWrite1h: 0,
      cacheWrite: 2_500_000,
      // 300 x $20/MTok     = 300 x 20,000 = 6,000,000
      output: 6_000_000,
      extras: [],
      // 4,000,000 + 400,000 + 2,500,000 + 6,000,000 = 12,900,000 ($0.0129)
      total: 12_900_000,
    });
    expect(result.price).toEqual({
      provider: "anthropic",
      modelId: "claude-opus-5-5",
      source: "models.dev",
      origin: "database",
      fetchedAt: "2026-12-14T00:00:00.000Z",
      speed: "standard",
      contextTier: null,
      inferenceGeo: "global",
      multiplier: 1,
      usdPerMTok: {
        input: 4,
        output: 20,
        cacheRead: 0.2,
        cacheWrite5m: 5,
        // 2 x input
        cacheWrite1h: 8,
      },
    });
    expect(result.unpricedReason).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it("splits cache writes into 5-minute and 1-hour rates", () => {
    const result = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(0, 0, 1000, 0, {
        cache_creation: {
          ephemeral_5m_input_tokens: 400,
          ephemeral_1h_input_tokens: 600,
        },
      }),
      price: opus,
    });
    // 5m: 400 x $5/MTok = 400 x 5,000 = 2,000,000
    // 1h: 600 x (2 x $4)/MTok = 600 x 8,000 = 4,800,000
    expect(result.cost?.cacheWrite5m).toBe(2_000_000);
    expect(result.cost?.cacheWrite1h).toBe(4_800_000);
    expect(result.cost?.cacheWrite).toBe(6_800_000);
    expect(result.cost?.total).toBe(6_800_000);
    expect(result.warnings).toEqual([]);
  });

  it("charges unknown cache-write TTLs at the dearer 1-hour rate", () => {
    const noSplit = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(0, 0, 1000, 0),
      price: opus,
    });
    // 1,000 x $8/MTok = 8,000,000
    expect(noSplit.cost?.cacheWrite1h).toBe(8_000_000);
    expect(noSplit.cost?.cacheWrite5m).toBe(0);
    expect(noSplit.warnings).toEqual(["cache-write-ttl-unknown"]);

    // A split that does not add up to the total is not trusted either.
    const badSplit = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(0, 0, 1000, 0, {
        cache_creation: {
          ephemeral_5m_input_tokens: 400,
          ephemeral_1h_input_tokens: 100,
        },
      }),
      price: opus,
    });
    expect(badSplit.cost?.cacheWrite1h).toBe(8_000_000);
    expect(badSplit.warnings).toEqual(["cache-write-ttl-unknown"]);
  });

  describe("context tier (Haiku 5.5, over 100,000 prompt tokens)", () => {
    it("uses base rates at exactly 100,000 prompt tokens", () => {
      const result = calculateCost({
        modelId: "claude-haiku-5-5",
        usage: usage(100_000, 0, 0, 1000),
        price: haiku,
      });
      // 100,000 x $0.10/MTok = 100,000 x 100 = 10,000,000
      // 1,000 x $0.50/MTok   = 1,000 x 500   =    500,000
      expect(result.cost?.total).toBe(10_500_000);
      expect(result.price?.contextTier).toBeNull();
    });

    it("reprices the whole request, cache tokens counted, above the threshold", () => {
      const result = calculateCost({
        modelId: "claude-haiku-5-5",
        // Uncached input alone (40,001) is under the threshold; with cache
        // reads and writes the prompt is 100,001 tokens.
        usage: usage(40_001, 50_000, 10_000, 2000, {
          cache_creation: {
            ephemeral_5m_input_tokens: 10_000,
            ephemeral_1h_input_tokens: 0,
          },
        }),
        price: haiku,
      });
      expect(result.cost).toMatchObject({
        // 40,001 x $0.50/MTok  = 40,001 x 500 = 20,000,500
        inputNoCache: 20_000_500,
        // 50,000 x $0.05/MTok  = 50,000 x 50  =  2,500,000
        cacheRead: 2_500_000,
        // 10,000 x $0.625/MTok = 10,000 x 625 =  6,250,000
        cacheWrite5m: 6_250_000,
        // 2,000 x $2.50/MTok   = 2,000 x 2,500 = 5,000,000 (output too)
        output: 5_000_000,
        // 20,000,500 + 2,500,000 + 6,250,000 + 5,000,000
        total: 33_750_500,
      });
      expect(result.price?.contextTier).toEqual({ aboveInputTokens: 100_000 });
      expect(result.price?.usdPerMTok).toEqual({
        input: 0.5,
        output: 2.5,
        cacheRead: 0.05,
        cacheWrite5m: 0.625,
        cacheWrite1h: 1,
      });
    });

    it("derives the 1-hour write from the tier's input rate", () => {
      const result = calculateCost({
        modelId: "claude-haiku-5-5",
        usage: usage(100_000, 0, 1000, 0, {
          cache_creation: {
            ephemeral_5m_input_tokens: 0,
            ephemeral_1h_input_tokens: 1000,
          },
        }),
        price: haiku,
      });
      // Prompt 101,000 -> tier. 1h = 2 x $0.50 = $1/MTok = 1,000 per token.
      expect(result.cost?.cacheWrite1h).toBe(1_000_000);
    });
  });

  it("does not round one cached token on the cheapest rate to zero", () => {
    const result = calculateCost({
      modelId: "claude-haiku-5-5",
      usage: usage(0, 1, 0, 0),
      price: haiku,
    });
    // 1 x $0.01/MTok = 10 nUSD
    expect(result.cost?.cacheRead).toBe(10);
    expect(result.cost?.total).toBe(10);
  });

  describe("fast mode", () => {
    it("uses the fast rates when the caller asks for fast", () => {
      const result = calculateCost({
        modelId: "claude-opus-5-5",
        usage: usage(1000, 1000, 0, 500),
        price: opus,
        speed: "fast",
      });
      // 1,000 x $8/MTok  = 8,000,000
      // 1,000 x $0.40/MTok = 400,000
      // 500 x $40/MTok   = 20,000,000
      expect(result.cost?.total).toBe(28_400_000);
      expect(result.price?.speed).toBe("fast");
    });

    it("trusts the speed the provider reports over the caller", () => {
      const reportedFast = calculateCost({
        modelId: "claude-opus-5-5",
        usage: usage(1000, 0, 0, 0, { speed: "fast" }),
        price: opus,
      });
      // 1,000 x $8/MTok = 8,000,000
      expect(reportedFast.cost?.total).toBe(8_000_000);
      expect(reportedFast.warnings).toEqual([]);

      const fellBack = calculateCost({
        modelId: "claude-opus-5-5",
        usage: usage(1000, 0, 0, 0, { speed: "standard" }),
        price: opus,
        speed: "fast",
      });
      // 1,000 x $4/MTok = 4,000,000
      expect(fellBack.cost?.total).toBe(4_000_000);
      expect(fellBack.price?.speed).toBe("standard");
      expect(fellBack.warnings).toEqual(["speed-mismatch"]);
    });

    it("returns no cost when the model has no fast price", () => {
      const result = calculateCost({
        modelId: "claude-sonnet-5-5",
        usage: usage(1000, 0, 0, 100),
        price: sonnet,
        speed: "fast",
      });
      expect(result.cost).toBeNull();
      expect(result.price).toBeNull();
      expect(result.unpricedReason).toBe("fast-price-unknown");
      expect(result.tokens.total).toBe(1100);
    });
  });

  it("applies the 1.1x multiplier for US-only inference", () => {
    const result = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(1000, 0, 0, 100, { inference_geo: "us" }),
      price: opus,
    });
    // 1,000 x 4,000 x 1.1 = 4,400,000
    // 100 x 20,000 x 1.1  = 2,200,000
    expect(result.cost?.inputNoCache).toBe(4_400_000);
    expect(result.cost?.output).toBe(2_200_000);
    expect(result.cost?.total).toBe(6_600_000);
    expect(result.price).toMatchObject({ inferenceGeo: "us", multiplier: 1.1 });
  });

  it("rounds each component half up to whole nUSD", () => {
    const tiny = quote("test-model", {
      standard: {
        // $0.0005/MTok = 0.5 nUSD per token
        input: 0.0005,
        output: 0.0005,
        cacheRead: 0.0005,
        cacheWrite: 0.0005,
        contextTiers: [],
      },
      fast: null,
    });
    const priced = (noCache: number, output: number) =>
      calculateCost({
        modelId: "test-model",
        usage: usage(noCache, 0, 0, output),
        price: tiny,
      }).cost;
    // 1 x 0.5 = 0.5 -> 1; 3 x 0.5 = 1.5 -> 2. Total is the sum: 3.
    expect(priced(1, 3)).toMatchObject({
      inputNoCache: 1,
      output: 2,
      total: 3,
    });
    // 2 x 0.5 = 1 exactly.
    expect(priced(2, 0)).toMatchObject({ inputNoCache: 1, total: 1 });
  });

  it("returns tokens but no cost for an unknown model", () => {
    const result = calculateCost({
      modelId: "claude-unknown-9",
      usage: usage(10, 0, 0, 5),
      price: null,
    });
    expect(result.cost).toBeNull();
    expect(result.price).toBeNull();
    expect(result.unpricedReason).toBe("unknown-model");
    expect(result.tokens).toMatchObject({ input: 10, output: 5, total: 15 });
  });

  it("refuses a price quoted for a different model", () => {
    const result = calculateCost({
      modelId: "claude-sonnet-5-5",
      usage: usage(10, 0, 0, 5),
      price: opus,
    });
    expect(result.cost).toBeNull();
    expect(result.unpricedReason).toBe("price-model-mismatch");
  });

  it("treats missing token fields as zero", () => {
    const empty = calculateCost({
      modelId: "claude-opus-5-5",
      usage: {},
      price: opus,
    });
    expect(empty.tokens).toEqual({
      input: 0,
      inputNoCache: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      output: 0,
      reasoning: null,
      total: 0,
    });
    expect(empty.cost?.total).toBe(0);
    expect(empty.warnings).toEqual([]);

    // Only a total input count: everything in it is uncached input.
    const totalsOnly = calculateCost({
      modelId: "claude-opus-5-5",
      usage: { inputTokens: 500, outputTokens: undefined },
      price: opus,
    });
    // 500 x 4,000 = 2,000,000
    expect(totalsOnly.tokens.inputNoCache).toBe(500);
    expect(totalsOnly.cost?.total).toBe(2_000_000);
  });

  it("counts invalid token counts as zero and says so", () => {
    const result = calculateCost({
      modelId: "claude-opus-5-5",
      usage: {
        inputTokenDetails: { noCacheTokens: -5, cacheReadTokens: 1.5 },
        outputTokens: 10,
      },
      price: opus,
    });
    expect(result.tokens).toMatchObject({ inputNoCache: 0, cacheRead: 0 });
    // 10 x 20,000 = 200,000
    expect(result.cost?.total).toBe(200_000);
    expect(result.warnings).toEqual(["invalid-token-count"]);
  });

  it("adds extra per-request charges and flags unpriced server tools", () => {
    const unpriced = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(0, 0, 0, 0, { server_tool_use: { web_search_requests: 2 } }),
      price: opus,
    });
    expect(unpriced.cost?.total).toBe(0);
    expect(unpriced.warnings).toEqual(["unpriced-server-tool-use"]);

    const priced = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(0, 0, 0, 0, { server_tool_use: { web_search_requests: 2 } }),
      price: opus,
      // e.g. $10 per 1,000 searches = $0.01 = 10,000,000 nUSD each
      extraCharges: [
        { kind: "web_search", quantity: 2, unitNanoUsd: 10_000_000 },
      ],
    });
    expect(priced.cost?.extras).toEqual([
      {
        kind: "web_search",
        quantity: 2,
        unitNanoUsd: 10_000_000,
        nanoUsd: 20_000_000,
      },
    ]);
    expect(priced.cost?.total).toBe(20_000_000);
    expect(priced.warnings).toEqual([]);
  });

  it("flags iterations served by another model", () => {
    const result = calculateCost({
      modelId: "claude-opus-5-5",
      usage: usage(10, 0, 0, 0, {
        iterations: [{ type: "message" }, { type: "advisor_message" }],
      }),
      price: opus,
    });
    expect(result.warnings).toEqual(["other-model-iterations"]);
  });

  it("accepts the AI SDK's LanguageModelUsage as is", () => {
    const sdkUsage: LanguageModelUsage = {
      inputTokens: 1200,
      inputTokenDetails: {
        noCacheTokens: 200,
        cacheReadTokens: 1000,
        cacheWriteTokens: 0,
      },
      outputTokens: 50,
      outputTokenDetails: { textTokens: 50, reasoningTokens: 0 },
      totalTokens: 1250,
      raw: { input_tokens: 200, cache_read_input_tokens: 1000 },
    };
    const result = calculateCost({
      modelId: "claude-sonnet-5-5",
      usage: sdkUsage,
      price: sonnet,
    });
    // 200 x 2,000 = 400,000; 1,000 x 100 = 100,000; 50 x 10,000 = 500,000
    expect(result.cost?.total).toBe(1_000_000);
  });

  it("keeps the largest call in safe integers", () => {
    const fable = quote("claude-fable-5-2", {
      standard: {
        input: 8,
        output: 40,
        cacheRead: 0.2,
        cacheWrite: 10,
        contextTiers: [],
      },
      fast: {
        input: 16,
        output: 80,
        cacheRead: 0.4,
        cacheWrite: 20,
        contextTiers: [],
      },
    });
    const result = calculateCost({
      modelId: "claude-fable-5-2",
      usage: usage(872_000, 0, 0, 128_000),
      price: fable,
      speed: "fast",
    });
    // 872,000 x 16,000 = 13,952,000,000; 128,000 x 80,000 = 10,240,000,000
    expect(result.cost?.total).toBe(24_192_000_000);
    expect(Number.isSafeInteger(result.cost?.total)).toBe(true);
  });
});
