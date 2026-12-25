import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ModelCallOptions } from "@/lib/ai/chat/model-types";
import { mockDoStream } from "./mock-model";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function streamOf(text: string) {
  const { stream } = await mockDoStream(
    {
      prompt: [{ role: "user", content: [{ type: "text", text }] }],
    } as ModelCallOptions,
    { modelId: "claude-opus-5-6", purpose: "chat" },
  );
  return stream.getReader();
}

it("mock:realistic keeps to the clock when it is read slowly", async () => {
  const startedAt = performance.now();
  const reader = await streamOf("mock:realistic");
  let deltas = 0;
  for (;;) {
    const next = reader.read();
    await vi.advanceTimersToNextTimerAsync();
    const { done, value } = await next;
    if (done) {
      break;
    }
    if (value.type === "text-delta" || value.type === "reasoning-delta") {
      deltas++;
      // A server that stops reading for a while every so often.
      if (deltas % 50 === 0) {
        await vi.advanceTimersByTimeAsync(500);
      }
    }
  }
  // 1.5 s, then one chunk every 62.5 ms: the pauses cost no time.
  const expected = 1500 + (deltas - 1) * 62.5;
  expect(deltas).toBeGreaterThan(250);
  expect(performance.now() - startedAt).toBeGreaterThanOrEqual(expected - 1);
  expect(performance.now() - startedAt).toBeLessThan(expected + 500);
});
