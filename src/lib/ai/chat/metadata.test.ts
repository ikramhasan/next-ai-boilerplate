import { describe, expect, expectTypeOf, it } from "vitest";
import type { MessageUsageData } from "@/components/ui/message-usage";
import {
  addUsage,
  type CallUsage,
  emptyUsage,
  toMessageUsage,
  usageBaseOf,
} from "./metadata";
import type { ChatMessageUsage } from "./types";

const call = (overrides: Partial<CallUsage> = {}): CallUsage => ({
  inputNoCacheTokens: 10,
  cacheReadTokens: 1000,
  cacheWriteTokens: 200,
  outputTokens: 50,
  reasoningTokens: 20,
  costNanoUsd: 3_000_000,
  ...overrides,
});

describe("usage metadata", () => {
  it("is exactly what the MessageUsage component renders", () => {
    expectTypeOf<ChatMessageUsage>().toExtend<MessageUsageData>();
  });

  it("adds calls and counts them", () => {
    const sums = addUsage(addUsage(emptyUsage(), call()), call());
    expect(sums).toMatchObject({
      inputNoCacheTokens: 20,
      cacheReadTokens: 2000,
      cacheWriteTokens: 400,
      outputTokens: 100,
      reasoningTokens: 40,
      costNanoUsd: 6_000_000,
      modelCalls: 2,
    });
  });

  it("makes the cost unknown once one call has no price", () => {
    const sums = addUsage(
      addUsage(emptyUsage(), call()),
      call({ costNanoUsd: null }),
    );
    expect(sums.costNanoUsd).toBeNull();
    expect(toMessageUsage(sums, {}).cost).toBeNull();
    // Tokens are still counted.
    expect(sums.outputTokens).toBe(100);
  });

  it("carries interrupted calls through sums and a continuation's base", () => {
    const run = { ...emptyUsage(), modelCalls: 2, interruptedCalls: 1 };
    const sums = addUsage(addUsage(emptyUsage(), run), run);
    expect(sums).toMatchObject({ modelCalls: 4, interruptedCalls: 2 });
    const usage = toMessageUsage(sums, {}, 1234);
    expect(usage).toMatchObject({ interruptedCalls: 2, contextTokens: 1234 });
    expect(usageBaseOf(usage)?.interruptedCalls).toBe(2);
    // Absent, not zero, when nothing was interrupted.
    expect(toMessageUsage(emptyUsage(), {})).not.toHaveProperty(
      "interruptedCalls",
    );
  });

  it("sums credits and carries them through a continuation's base", () => {
    const sums = addUsage(
      addUsage(emptyUsage(), call({ creditMicros: 1_000 })),
      call({ creditMicros: 2_500 }),
    );
    expect(sums.creditMicros).toBe(3_500);
    const usage = toMessageUsage(sums, {});
    expect(usage.creditMicros).toBe(3_500);
    expect(usageBaseOf(usage)?.creditMicros).toBe(3_500);
    // A call that did not report credits adds nothing; none at all: absent.
    expect(addUsage(sums, call()).creditMicros).toBe(3_500);
    expect(toMessageUsage(emptyUsage(), {})).not.toHaveProperty("creditMicros");
  });

  it("keeps the first turn's time to first token", () => {
    const sums = addUsage(
      addUsage(emptyUsage(), call({ timeToFirstTokenMs: 300 })),
      call({ timeToFirstTokenMs: 90 }),
    );
    expect(sums.timeToFirstTokenMs).toBe(300);
  });

  it("formats totals in dollars and names a fallback model", () => {
    const usage = toMessageUsage(addUsage(emptyUsage(), call()), {
      servedModel: "claude-sonnet-5-5",
      requestedModel: "claude-opus-5-5",
    });
    expect(usage).toMatchObject({
      inputTokens: 10,
      totalTokens: 10 + 1000 + 200 + 50,
      cost: 0.003,
      costNanoUsd: 3_000_000,
      currency: "USD",
      model: "claude-sonnet-5-5",
      requestedModel: "claude-opus-5-5",
      modelCalls: 1,
    });
    expect(
      toMessageUsage(emptyUsage(), {
        servedModel: "claude-opus-5-5",
        requestedModel: "claude-opus-5-5",
      }).requestedModel,
    ).toBeUndefined();
  });

  it("round-trips stored usage into the base a continuation adds to", () => {
    const sums = addUsage(emptyUsage(), call());
    sums.toolCalls = 1;
    sums.durationMs = 1234;
    const stored = toMessageUsage(sums, { requestedModel: "claude-opus-5-5" });
    expect(usageBaseOf(stored)).toEqual(sums);
    expect(usageBaseOf(undefined)).toBeNull();
  });
});
