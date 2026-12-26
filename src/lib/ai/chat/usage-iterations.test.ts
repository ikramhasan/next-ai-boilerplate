import { describe, expect, it } from "vitest";
import {
  compactionCacheTokens,
  estimatePromptTokens,
  withCompactionCache,
} from "./usage-iterations";

/** An on-demand compaction's usage as Anthropic returned it (Haiku 5.5). */
const raw = {
  input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation: {
    ephemeral_5m_input_tokens: 0,
    ephemeral_1h_input_tokens: 0,
  },
  output_tokens: 0,
  iterations: [
    {
      type: "compaction",
      input_tokens: 60,
      output_tokens: 377,
      cache_creation_input_tokens: 355,
      cache_read_input_tokens: 839,
      cache_creation: {
        ephemeral_5m_input_tokens: 355,
        ephemeral_1h_input_tokens: 0,
      },
    },
  ],
};

/** What `@ai-sdk/anthropic` made of it: the cache tokens are missing. */
const sdkUsage = {
  inputTokens: { total: 60, noCache: 60, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 377, text: undefined, reasoning: undefined },
  raw,
};

describe("withCompactionCache", () => {
  it("adds the summary's cache reads and writes, with their TTL split", () => {
    const usage = withCompactionCache(sdkUsage);
    expect(usage.inputTokens).toEqual({
      total: 60 + 839 + 355,
      noCache: 60,
      cacheRead: 839,
      cacheWrite: 355,
    });
    expect(usage.outputTokens).toBe(sdkUsage.outputTokens);
    expect((usage.raw as typeof raw).cache_creation).toEqual({
      ephemeral_5m_input_tokens: 355,
      ephemeral_1h_input_tokens: 0,
    });
    expect((usage.raw as typeof raw).iterations).toBe(raw.iterations);
  });

  it("leaves every other call alone", () => {
    const answer = {
      ...sdkUsage,
      raw: {
        ...raw,
        iterations: [{ ...raw.iterations[0], type: "message" }],
      },
    };
    expect(withCompactionCache(answer)).toBe(answer);
    const plain = { ...sdkUsage, raw: { input_tokens: 5 } };
    expect(withCompactionCache(plain)).toBe(plain);
  });

  it("charges a write whose split does not add up at the 1-hour rate", () => {
    expect(
      compactionCacheTokens({
        iterations: [
          {
            type: "compaction",
            cache_creation_input_tokens: 100,
            cache_read_input_tokens: 0,
          },
        ],
      }),
    ).toEqual({ read: 0, write5m: 0, write1h: 100 });
  });
});

/** `tokens` of content, and the few its role and types come to. */
const expectAbout = (estimate: number, tokens: number) => {
  expect(estimate).toBeGreaterThanOrEqual(tokens);
  expect(estimate).toBeLessThan(tokens + 20);
};

describe("estimatePromptTokens", () => {
  it("counts the text a prompt carries and its files by kind, not their bytes or signatures", () => {
    const text = "x".repeat(350);
    expect(
      estimatePromptTokens([
        { role: "system", content: text },
        {
          role: "user",
          content: [
            { type: "text", text },
            {
              type: "file",
              mediaType: "image/webp",
              data: { type: "data", data: new Uint8Array(10_000) },
            },
          ],
        },
        {
          role: "assistant",
          content: [
            {
              type: "reasoning",
              text,
              providerOptions: { anthropic: { signature: "s".repeat(5_000) } },
            },
          ],
        },
      ]),
    ).toBeGreaterThanOrEqual(300);
    expectAbout(
      estimatePromptTokens([
        {
          role: "user",
          content: [
            {
              type: "file",
              mediaType: "image/webp",
              data: { type: "data", data: new Uint8Array(10_000) },
            },
          ],
        },
      ]),
      1600,
    );
  });

  it("counts a PDF by its size in pages and a text file by its characters", () => {
    const file = (mediaType: string, bytes: number) => [
      {
        role: "user",
        content: [
          {
            type: "file",
            mediaType,
            data: { type: "data", data: new Uint8Array(bytes) },
          },
        ],
      },
    ];
    expectAbout(estimatePromptTokens(file("application/pdf", 250_000)), 6000);
    expectAbout(estimatePromptTokens(file("text/plain", 3500)), 1000);
  });
});
