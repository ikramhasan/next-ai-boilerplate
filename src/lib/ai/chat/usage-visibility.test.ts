import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";
import type { ChatMessageMetadata, ChatUIMessage } from "./types";
import {
  redactChunk,
  redactChunks,
  redactMessage,
  redactMetadata,
} from "./usage-visibility";

const full: ChatMessageMetadata = {
  runId: "wrun_1",
  requestedModel: "claude-opus-5-5",
  effort: "medium",
  status: "completed",
  finishReason: "stop",
  reasoningMs: [1200, null],
  error: {
    kind: "overloaded",
    message: "Busy.",
    retryAfter: 5,
    // A field the type does not have must not pass either.
    ...({ detail: "provider text" } as object),
  },
  usage: {
    model: "claude-sonnet-5-5",
    requestedModel: "claude-opus-5-5",
    inputTokens: 10,
    cacheReadTokens: 20,
    cacheWriteTokens: 30,
    outputTokens: 40,
    reasoningTokens: 5,
    totalTokens: 100,
    cost: 0.01,
    costNanoUsd: 10_000_000,
    currency: "USD",
    durationMs: 900,
    timeToFirstTokenMs: 300,
    modelCalls: 2,
    interruptedCalls: 1,
    toolCalls: 1,
    contextTokens: 75,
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
  "detail",
];

describe("redactMetadata", () => {
  it("keeps what the chat needs and nothing of the usage", () => {
    expect(redactMetadata(full)).toEqual({
      runId: "wrun_1",
      requestedModel: "claude-opus-5-5",
      effort: "medium",
      status: "completed",
      finishReason: "stop",
      reasoningMs: [1200, null],
      error: { kind: "overloaded", message: "Busy.", retryAfter: 5 },
      usage: {
        contextTokens: 75,
        model: "claude-sonnet-5-5",
        requestedModel: "claude-opus-5-5",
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
          contextTokens: undefined,
          model: undefined,
          requestedModel: undefined,
        } as ChatMessageMetadata["usage"],
      }),
    ).toEqual({ status: "streaming" });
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
