import { WorkflowAgent } from "@ai-sdk/workflow";
import { isStepCount, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { contextNearlyFull, outcomeOf } from "./turn-outcome";
import { cutShortOf } from "./types";

/*
 * The real agent loop with a scripted model: a tripwire for how the SDK
 * reports a run that ended early (it returns normally, without an error).
 */

const USAGE = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

const ENDED = { stopped: false, continuing: false };

const tools = {
  askUser: tool({ inputSchema: z.object({ questions: z.string() }) }),
  look: tool({ inputSchema: z.object({}), execute: async () => "ok" }),
};

/** Run the agent; the model goes silent in call `stallAt`. */
async function run({
  finish,
  stallAt,
  call: toolCall = { toolName: "look", input: "{}" },
  inputTokens = 1,
}: {
  finish: "stop" | "tool-calls" | "length";
  stallAt?: number;
  /** The tool call of each step that ends in one. */
  call?: { toolName: string; input: string };
  inputTokens?: number;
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
            if (finish === "tool-calls" || toolCall.toolName === "askUser") {
              controller.enqueue({
                type: "tool-call",
                toolCallId: `call-${call}`,
                ...toolCall,
              });
            }
            controller.enqueue({
              type: "finish",
              finishReason: { unified: finish, raw: finish },
              usage: {
                ...USAGE,
                inputTokens: { ...USAGE.inputTokens, total: inputTokens },
              },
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
    stopWhen: [isStepCount(3), contextNearlyFull("claude-opus-5-6")],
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
    const outcome = outcomeOf(settled, ENDED);
    expect(outcome).toEqual({ status: "completed", finishReason: "stop" });
    expect(cutShortOf(outcome)).toBeNull();
  });

  it("the step limit pauses", async () => {
    const { settled, calls } = await run({ finish: "tool-calls" });
    const outcome = outcomeOf(settled, ENDED);
    expect(calls).toBe(3);
    expect(outcome.status).toBe("completed");
    expect(cutShortOf(outcome)).toBe("paused");
  });

  it("max_tokens is the length limit", async () => {
    const { settled } = await run({ finish: "length" });
    expect(cutShortOf(outcomeOf(settled, ENDED))).toBe("length");
  });

  it("a timeout after finished steps pauses, keeping the work", async () => {
    const { settled } = await run({ finish: "tool-calls", stallAt: 2 });
    expect(settled.aborted).toBe(true);
    expect(settled.result.steps).toHaveLength(1);
    expect(cutShortOf(outcomeOf(settled, ENDED))).toBe("paused");
  });

  it("a timeout in the first call is a failure to retry", async () => {
    const { settled } = await run({ finish: "stop", stallAt: 1 });
    expect(settled.aborted).toBe(true);
    const outcome = outcomeOf(settled, ENDED);
    expect(outcome.status).toBe("failed");
    expect(outcome.error?.kind).toBe("network");
    // The user's own stop wins over the abort it causes.
    expect(outcomeOf(settled, { ...ENDED, stopped: true })).toEqual({
      status: "stopped",
    });
  });

  it("a timeout right after an approval keeps the message's work", async () => {
    const { settled } = await run({ finish: "stop", stallAt: 1 });
    const outcome = outcomeOf(settled, { ...ENDED, continuing: true });
    expect(cutShortOf(outcome)).toBe("paused");
  });

  it("a nearly full context window pauses", async () => {
    const full = await run({ finish: "tool-calls", inputTokens: 800_000 });
    expect(full.calls).toBe(1);
    expect(cutShortOf(outcomeOf(full.settled, ENDED))).toBe("paused");
    const room = await run({ finish: "tool-calls", inputTokens: 799_999 });
    expect(room.calls).toBe(3);
  });

  it("waits for a question, but not for one that was cut off", async () => {
    const asked = await run({
      finish: "tool-calls",
      call: { toolName: "askUser", input: '{"questions":"Which?"}' },
    });
    expect(outcomeOf(asked.settled, ENDED).status).toBe("awaiting-input");
    const cut = await run({
      finish: "length",
      call: { toolName: "askUser", input: '{"questions":' },
    });
    expect(cutShortOf(outcomeOf(cut.settled, ENDED))).toBe("length");
    const invalid = await run({
      finish: "tool-calls",
      call: { toolName: "askUser", input: "{}" },
    });
    expect(cutShortOf(outcomeOf(invalid.settled, ENDED))).toBe("paused");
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
