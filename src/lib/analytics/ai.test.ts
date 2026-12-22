import { expect, it, vi } from "vitest";
import type { modelCall } from "@/db/schema/chat";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", () => ({ db: {} }));
vi.mock("./server", () => ({ analyticsClient: () => null, track: vi.fn() }));

const { generationProperties } = await import("./ai");

type CallRow = typeof modelCall.$inferSelect;

const ROW = {
  runId: "wrun_1",
  callKey: "wrun_1:step:1",
  purpose: "chat",
  status: "completed",
  requestedModelId: "claude-opus-5-6",
  servedModelId: "claude-sonnet-5-6",
  finishReason: "stop",
  attempt: 1,
  inputTokens: 1300,
  inputNoCacheTokens: 100,
  cacheReadTokens: 1000,
  cacheWriteTokens: 200,
  outputTokens: 50,
  reasoningTokens: 10,
  estimatedOutputTokens: null,
  costInputNoCacheNanoUsd: 1_000_000,
  costCacheReadNanoUsd: 2_000_000,
  costCacheWriteNanoUsd: 3_000_000,
  costOutputNanoUsd: 4_000_000,
  costNanoUsd: 10_000_000,
  estimatedCostNanoUsd: null,
  creditMicros: 1_500_000,
  latencyMs: 2500,
  timeToFirstTokenMs: 400,
  rawUsage: { secret: "raw" },
  providerMetadata: { secret: "raw" },
} as unknown as CallRow;

it("reports a call's figures as the ledger has them", () => {
  const properties = generationProperties(ROW, "chat-1");
  expect(properties).toMatchObject({
    $ai_trace_id: "wrun_1",
    $ai_session_id: "chat-1",
    $ai_model: "claude-sonnet-5-6",
    requested_model: "claude-opus-5-6",
    // Without the cached tokens, and says so.
    $ai_input_tokens: 100,
    $ai_cache_reporting_exclusive: true,
    $ai_total_cost_usd: 0.01,
    $ai_latency: 2.5,
    $ai_time_to_first_token: 0.4,
    credits: 1.5,
    cost_estimated: false,
  });
  expect(
    properties.$ai_input_cost_usd + properties.$ai_output_cost_usd,
  ).toBeCloseTo(properties.$ai_total_cost_usd, 9);
  expect(JSON.stringify(properties)).not.toContain("raw");
});

it("counts a stopped call's estimate, and marks it", () => {
  const properties = generationProperties(
    {
      ...ROW,
      status: "interrupted",
      outputTokens: 0,
      estimatedOutputTokens: 80,
      costOutputNanoUsd: null,
      costNanoUsd: 6_000_000,
      estimatedCostNanoUsd: 5_000_000,
    } as CallRow,
    null,
  );
  expect(properties.$ai_output_tokens).toBe(80);
  expect(properties.$ai_total_cost_usd).toBeCloseTo(0.011, 9);
  expect(properties.interrupted).toBe(true);
  expect(properties.cost_estimated).toBe(true);
});
