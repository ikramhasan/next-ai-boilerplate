import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";
import type { ChatMessageMetadata, ChatUIMessage } from "./types";
import {
  contextPercentOf,
  redactChunk,
  redactChunks,
  redactMessage,
  redactMetadata,
  sharedMetadata,
} from "./usage-visibility";

const full: ChatMessageMetadata = {
  runId: "wrun_1",
  requestedModel: "claude-opus-5-6",
  effort: "medium",
  status: "completed",
  sentAt: 1_766_000_000_000,
  finishReason: "stop",
  reasoningMs: [1200, null],
  compaction: "done",
  error: {
    kind: "overloaded",
    message: "Busy.",
    retryAfter: 5,
    // A field the type does not have must not pass either.
    ...({ detail: "provider text" } as object),
  },
  usage: {
    model: "claude-sonnet-5-6",
    requestedModel: "claude-opus-5-6",
    inputTokens: 10,
    cacheReadTokens: 20,
    cacheWriteTokens: 30,
    outputTokens: 40,
    reasoningTokens: 5,
    totalTokens: 100,
    cost: 0.01,
    costNanoUsd: 10_000_000,
    creditMicros: 1_750_000,
    currency: "USD",
    durationMs: 900,
    timeToFirstTokenMs: 300,
    modelCalls: 2,
    interruptedCalls: 1,
    toolCalls: 1,
    contextTokens: 420_000,
  },
};

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) {
      keysOf(entry, into);
    }
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      into.add(key);
      keysOf(entry, into);
    }
  }
  return into;
}

const USAGE_KEYS = [
  "inputTokens",
  "cacheReadTokens",
  "cacheWriteTokens",
  "outputTokens",
  "reasoningTokens",
  "totalTokens",
  "cost",
  "costNanoUsd",
  "currency",
  "durationMs",
  "timeToFirstTokenMs",
  "modelCalls",
  "interruptedCalls",
  "toolCalls",
  "contextTokens",
  "detail",
];

describe("redactMetadata", () => {
  it("keeps what the chat needs and nothing of the usage", () => {
    expect(redactMetadata(full)).toEqual({
      runId: "wrun_1",
      requestedModel: "claude-opus-5-6",
      effort: "medium",
      status: "completed",
      sentAt: 1_766_000_000_000,
      finishReason: "stop",
      reasoningMs: [1200, null],
      error: { kind: "overloaded", message: "Busy.", retryAfter: 5 },
      compaction: "done",
      usage: {
        creditMicros: 1_750_000,
        contextPercent: 42,
        model: "claude-sonnet-5-6",
        requestedModel: "claude-opus-5-6",
      },
    });
    const keys = keysOf(redactMetadata(full));
    for (const key of USAGE_KEYS) {
      expect(keys.has(key), key).toBe(false);
    }
  });

  it("drops fields it does not know (an allow-list)", () => {
    const extra = {
      ...full,
      secretCost: 5,
      usage: { ...full.usage, newCounter: 9 },
    } as unknown as ChatMessageMetadata;
    const keys = keysOf(redactMetadata(extra));
    expect(keys.has("secretCost")).toBe(false);
    expect(keys.has("newCounter")).toBe(false);
  });

  it("omits usage entirely when nothing of it is visible", () => {
    const { usage: _usage, ...rest } = full;
    expect(redactMetadata(rest).usage).toBeUndefined();
    expect(
      redactMetadata({
        status: "streaming",
        usage: {
          ...full.usage,
          creditMicros: undefined,
          contextTokens: undefined,
          model: undefined,
          requestedModel: undefined,
        } as ChatMessageMetadata["usage"],
      }),
    ).toEqual({ status: "streaming" });
  });
});

describe("contextPercentOf", () => {
  it("is a whole percentage that never reads empty or full when it is not", () => {
    expect(contextPercentOf(0, 1000)).toBe(0);
    expect(contextPercentOf(1, 1000)).toBe(1);
    expect(contextPercentOf(424, 1000)).toBe(42);
    expect(contextPercentOf(999, 1000)).toBe(99);
    expect(contextPercentOf(1000, 1000)).toBe(100);
    expect(contextPercentOf(5000, 1000)).toBe(100);
    expect(contextPercentOf(10, 0)).toBe(0);
  });
});

describe("redactMetadata context", () => {
  it("uses the answering model's window, else the one picked", () => {
    const usage = { ...full.usage, contextTokens: 250_000 };
    expect(
      redactMetadata({ ...full, usage } as ChatMessageMetadata).usage,
    ).toMatchObject({ contextPercent: 25 });
    const unknownServed = {
      ...full,
      usage: { ...usage, model: "claude-unknown-1", requestedModel: undefined },
    } as ChatMessageMetadata;
    expect(redactMetadata(unknownServed).usage).toMatchObject({
      contextPercent: 25,
    });
  });

  it("leaves the percentage out when no model is known", () => {
    const metadata = {
      usage: {
        ...full.usage,
        model: "claude-unknown-1",
        requestedModel: undefined,
      },
    } as ChatMessageMetadata;
    expect(redactMetadata(metadata).usage).not.toHaveProperty("contextPercent");
  });
});

describe("redactMessage", () => {
  const message: ChatUIMessage = {
    id: "m1",
    role: "assistant",
    parts: [{ type: "text", text: "Hello" }],
    metadata: full,
  };

  it("passes an admin's copy through untouched", () => {
    expect(redactMessage(message, { showUsage: true })).toBe(message);
  });

  it("redacts everyone else's copy and keeps the parts", () => {
    const visible = redactMessage(message, { showUsage: false });
    expect(visible.parts).toEqual(message.parts);
    expect(visible.metadata).toEqual(redactMetadata(full));
    expect(message.metadata).toBe(full);
  });
});

describe("redactChunk", () => {
  it("redacts metadata on every chunk that carries it", () => {
    for (const chunk of [
      { type: "start", messageId: "m1", messageMetadata: full },
      { type: "message-metadata", messageMetadata: full },
      { type: "finish", messageMetadata: full },
    ] as UIMessageChunk[]) {
      const visible = redactChunk(chunk) as { messageMetadata: unknown };
      expect(visible.messageMetadata).toEqual(redactMetadata(full));
    }
  });

  it("leaves other chunks alone", () => {
    const delta = {
      type: "text-delta",
      id: "t",
      delta: "Hi",
    } as UIMessageChunk;
    expect(redactChunk(delta)).toBe(delta);
  });

  it("maps one chunk to one chunk, so resume indexes stay put", async () => {
    const chunks = [
      { type: "start", messageId: "m1", messageMetadata: full },
      { type: "text-delta", id: "t", delta: "Hi" },
      { type: "message-metadata", messageMetadata: full },
      { type: "finish" },
    ] as UIMessageChunk[];
    for (const showUsage of [true, false]) {
      const out: UIMessageChunk[] = [];
      const stream = new ReadableStream<UIMessageChunk>({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(chunk);
          }
          controller.close();
        },
      }).pipeThrough(redactChunks({ showUsage }));
      for await (const chunk of stream) {
        out.push(chunk);
      }
      expect(out).toHaveLength(chunks.length);
      expect(out.map((chunk) => chunk.type)).toEqual(
        chunks.map((chunk) => chunk.type),
      );
      const keys = keysOf(out);
      expect(keys.has("costNanoUsd")).toBe(showUsage);
    }
  });
});

describe("sharedMetadata", () => {
  it("keeps only what a read-only rendering needs", () => {
    expect(sharedMetadata(full)).toEqual({
      status: "completed",
      finishReason: "stop",
      reasoningMs: [1200, null],
    });
  });

  it("does not say that the owner had the chat summarized", () => {
    const compacted = { ...full, compactedAfter: true as const };
    expect(redactMetadata(compacted).compactedAfter).toBe(true);
    expect(sharedMetadata(compacted)).toEqual(sharedMetadata(full));
  });

  it("has no usage, run, model, effort or error, not even credits", () => {
    const keys = keysOf(sharedMetadata(full));
    for (const key of [
      ...USAGE_KEYS,
      "usage",
      "creditMicros",
      "contextPercent",
      "runId",
      "requestedModel",
      "model",
      "effort",
      "error",
      "kind",
      "message",
      "retryAfter",
    ]) {
      expect(keys.has(key), key).toBe(false);
    }
  });

  it("drops fields it does not know (an allow-list)", () => {
    const extra = {
      ...full,
      secretCost: 5,
      error: { ...full.error, detail: "provider text", requestId: "req_1" },
    } as unknown as ChatMessageMetadata;
    expect(Object.keys(sharedMetadata(extra)).sort()).toEqual([
      "finishReason",
      "reasoningMs",
      "status",
    ]);
  });

  it("is empty for metadata with nothing to show", () => {
    expect(sharedMetadata({ runId: "wrun_2", usage: full.usage })).toEqual({});
  });

  it("only passes numbers (or null) as reasoning times", () => {
    const odd = {
      reasoningMs: [5, "x", { cost: 1 }, null],
    } as unknown as ChatMessageMetadata;
    expect(sharedMetadata(odd).reasoningMs).toEqual([5, null, null, null]);
  });
});
