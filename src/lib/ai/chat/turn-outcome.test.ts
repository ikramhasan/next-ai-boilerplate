import { WorkflowAgent } from "@ai-sdk/workflow";
import { isStepCount, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { outcomeOf } from "./turn-outcome";
import { cutShortOf } from "./types";

/*
 * The real agent loop with a scripted model: a tripwire for how the SDK
 * reports a run that ended early (it returns normally, without an error).
 */

const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const tools = {
  look: tool({ inputSchema: z.object({}), execute: async () => "ok" }),
};

/** Run the agent; the model goes silent in call `stallAt`. */
async function run({
  finish,
  stallAt,
}: {
  finish: "stop" | "tool-calls" | "length";
  stallAt?: number;
}) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => {
      calls++;
      const call = calls;
      return {
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
            controller.enqueue({ type: "text-start", id: "t" });
            controller.enqueue({ type: "text-delta", id: "t", delta: "Hi" });
            if (call === stallAt) {
              abortSignal?.addEventListener("abort", () =>
                controller.error(abortSignal.reason),
              );
              return;
            }
            controller.enqueue({ type: "text-end", id: "t" });
            if (finish === "tool-calls") {
              controller.enqueue({
                type: "tool-call",
                toolCallId: `call-${call}`,
                toolName: "look",
                input: "{}",
              });
            }
            controller.enqueue({
              type: "finish",
              finishReason: { unified: finish, raw: finish },
              usage: USAGE,
            });
            controller.close();
          },
        }),
      };
    },
  });
  let aborted = false;
  const result = await new WorkflowAgent({ model, tools }).stream({
    messages: [{ role: "user", content: "Hello" }],
    writable: new WritableStream(),
    stopWhen: isStepCount(3),
    timeout: { chunkMs: 100 },
    onAbort: () => {
      aborted = true;
    },
  });
  return { settled: { ok: true, result, aborted } as const, calls };
}

describe("outcomeOf", () => {
  it("a finished answer is not cut short", async () => {
    const { settled } = await run({ finish: "stop" });
    const outcome = outcomeOf(settled, false);
    expect(outcome).toEqual({ status: "completed", finishReason: "stop" });
    expect(cutShortOf(outcome)).toBeNull();
  });

  it("the step limit pauses", async () => {
    const { settled, calls } = await run({ finish: "tool-calls" });
    const outcome = outcomeOf(settled, false);
    expect(calls).toBe(3);
    expect(outcome.status).toBe("completed");
    expect(cutShortOf(outcome)).toBe("paused");
  });

  it("max_tokens is the length limit", async () => {
    const { settled } = await run({ finish: "length" });
    expect(cutShortOf(outcomeOf(settled, false))).toBe("length");
  });

  it("a timeout after finished steps pauses, keeping the work", async () => {
    const { settled } = await run({ finish: "tool-calls", stallAt: 2 });
    expect(settled.aborted).toBe(true);
    expect(settled.result.steps).toHaveLength(1);
    expect(cutShortOf(outcomeOf(settled, false))).toBe("paused");
  });

  it("a timeout in the first call is a failure to retry", async () => {
    const { settled } = await run({ finish: "stop", stallAt: 1 });
    expect(settled.aborted).toBe(true);
    const outcome = outcomeOf(settled, false);
    expect(outcome.status).toBe("failed");
    expect(outcome.error?.kind).toBe("network");
    // The user's own stop wins over the abort it causes.
    expect(outcomeOf(settled, true)).toEqual({ status: "stopped" });
  });
});

describe("cutShortOf", () => {
  it("leaves statuses that speak for themselves alone", () => {
    expect(cutShortOf(undefined)).toBeNull();
    expect(cutShortOf({ status: "completed" })).toBeNull();
    for (const status of [
      "awaiting-approval",
      "awaiting-input",
      "stopped",
      "failed",
    ] as const) {
      expect(cutShortOf({ status, finishReason: "tool-calls" })).toBeNull();
    }
  });
});
