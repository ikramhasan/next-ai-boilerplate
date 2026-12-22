import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STOP_REASON } from "./errors";
import { createChatLanguageModel } from "./model";
import type { ModelCallOptions, ModelStreamPart } from "./model-types";

/*
 * What an answer cut off mid-stream is charged for: the streaming time the
 * meter is given. The provider sends for 3 seconds, then goes silent.
 */

const { meterInterruption } = vi.hoisted(() => ({
  meterInterruption: vi.fn(async (_input: unknown) => undefined),
}));

vi.mock("./meter", () => ({
  beginModelCall: async () => "call",
  meterResponseStart: async () => undefined,
  meterInterruption,
}));

vi.mock("@/lib/ai/mock/mock-model", () => ({
  mockDoStream: async ({ abortSignal }: ModelCallOptions) => ({
    stream: new ReadableStream<ModelStreamPart>({
      start(controller) {
        controller.enqueue({
          type: "custom",
          kind: "anthropic.message_start",
          providerMetadata: { anthropic: { id: "msg", usage: {} } },
        });
        controller.enqueue({ type: "text-start", id: "t" });
        setTimeout(
          () =>
            controller.enqueue({ type: "text-delta", id: "t", delta: "Hi" }),
          3000,
        );
        abortSignal?.addEventListener("abort", () =>
          controller.error(abortSignal.reason),
        );
      },
    }),
  }),
}));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

/** Stream until silent, abort 2 minutes in, and read what was charged. */
async function streamedMsWhenCutBy(reason: unknown): Promise<number> {
  const abort = new AbortController();
  const model = createChatLanguageModel({
    provider: "mock",
    modelId: "claude-opus-5-6",
    userId: "user",
    purpose: "chat",
  });
  const { stream } = await model.doStream({
    prompt: [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
    abortSignal: abort.signal,
  });
  const reader = stream.getReader();
  const drained = (async () => {
    for (;;) {
      if ((await reader.read()).done) {
        return;
      }
    }
  })().catch(() => undefined);
  await vi.advanceTimersByTimeAsync(120_000);
  abort.abort(reason);
  await vi.advanceTimersByTimeAsync(0);
  await drained;
  expect(meterInterruption).toHaveBeenCalledOnce();
  const [input] = meterInterruption.mock.calls[0] as unknown as [
    { output: { streamedMs: number } },
  ];
  return input.output.streamedMs;
}

describe("an answer cut off mid-stream", () => {
  it("is not charged for the silence before a timeout", async () => {
    const timeout = new DOMException("Chunk timeout", "TimeoutError");
    expect(await streamedMsWhenCutBy(timeout)).toBe(3000);
  });

  it("is charged up to the moment the user stops it", async () => {
    expect(await streamedMsWhenCutBy(STOP_REASON)).toBe(120_000);
  });
});
