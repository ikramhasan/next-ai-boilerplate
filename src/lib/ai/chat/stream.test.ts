import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";
import {
  assembleMessage,
  type StreamDecoration,
  toUIChunkStream,
} from "./stream";
import fixture from "./stream-fixture.json";
import type {
  ChatMessageMetadata,
  ChatMessageUsage,
  ChatUIMessage,
} from "./types";

/*
 * The stream pipeline's contract: every reader (the POST, any reconnect,
 * the final save) sees the same chunks at the same indexes. The fixture is
 * the raw durable stream of a real two-step tool turn (mock model).
 */

const decoration: StreamDecoration = {
  runId: "wrun_test",
  messageId: "0193c1d2-7e4f-7a00-8b00-0000000000aa",
  requestedModel: "claude-opus-5-6",
  effort: "medium",
  base: null,
};

type Part = Record<string, unknown> & { type: string };
const raw = fixture as Part[];

function source(parts: readonly Part[]): ReadableStream<ModelCallStreamPart> {
  return new ReadableStream({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(
          structuredClone(part) as unknown as ModelCallStreamPart,
        );
      }
      controller.close();
    },
  });
}

async function collect(
  parts: readonly Part[],
  startIndex = 0,
  options: Partial<StreamDecoration> = {},
): Promise<UIMessageChunk[]> {
  const chunks: UIMessageChunk[] = [];
  const reader = toUIChunkStream(
    source(parts),
    { ...decoration, ...options },
    startIndex,
  ).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return chunks;
    }
    chunks.push(value);
  }
}

async function assembleChunks(
  chunks: UIMessageChunk[],
): Promise<ChatUIMessage | undefined> {
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  let message: ChatUIMessage | undefined;
  for await (const next of readUIMessageStream<ChatUIMessage>({ stream })) {
    message = next;
  }
  return message;
}

/** The pipeline's own output: always the full usage (it is admin data). */
type FullMetadata = Omit<ChatMessageMetadata, "usage"> & {
  usage?: ChatMessageUsage;
};

function metadataChunks(chunks: UIMessageChunk[]) {
  return chunks
    .filter((chunk) => chunk.type === "message-metadata")
    .map(
      (chunk) =>
        (chunk as { messageMetadata: FullMetadata | undefined })
          .messageMetadata,
    );
}

/** The fixture with its first model call run twice (a re-run step). */
function withRerun(): Part[] {
  const first = raw[0]?.attemptId as string;
  const attempt = raw.filter((part) => part.attemptId === first);
  const end = raw.findIndex(
    (part) => part.type === "model-call-end" && part.attemptId === first,
  );
  const copy = attempt.map((part): Part => {
    const clone: Part = { ...structuredClone(part), attemptId: "rerun01" };
    if (clone.type === "model-call-end") {
      clone.usage = { ...(clone.usage as object), outputTokens: 999 };
    }
    return clone;
  });
  const parts: Part[] = [
    ...raw.slice(0, end + 1),
    ...copy,
    ...raw.slice(end + 1),
  ];
  // The workflow continued with the re-run.
  return parts.map((part) =>
    part.commitAttemptId === first
      ? { ...part, commitAttemptId: "rerun01" }
      : part,
  );
}

describe("toUIChunkStream", () => {
  it("is deterministic", async () => {
    expect(await collect(raw)).toEqual(await collect(raw));
  });

  it("resumes at every index with exactly the remaining chunks", async () => {
    const full = await collect(raw);
    expect(full.length).toBeGreaterThan(30);
    for (let index = 0; index <= full.length; index++) {
      expect(await collect(raw, index)).toEqual(full.slice(index));
    }
  });

  it("stamps the message id and the run on the first chunk", async () => {
    const [start] = await collect(raw);
    expect(start).toEqual({
      type: "start",
      messageId: decoration.messageId,
      messageMetadata: {
        runId: "wrun_test",
        requestedModel: "claude-opus-5-6",
        effort: "medium",
        status: "streaming",
      },
    });
  });

  it("turns usage into metadata and ends with the run's billed totals", async () => {
    const chunks = await collect(raw);
    expect(
      chunks.some((chunk) => (chunk as { type: string }).type === "custom"),
    ).toBe(false);
    const metadata = metadataChunks(chunks);
    expect(metadata.map((entry) => entry?.usage?.modelCalls)).toEqual([
      1, 2, 2,
    ]);
    const final = metadata.at(-1);
    expect(final).toMatchObject({ status: "completed", finishReason: "stop" });
    expect(final?.usage).toMatchObject({ modelCalls: 2, toolCalls: 1 });
  });

  it("turns the compaction states into metadata, each once", async () => {
    const state = (value: string) => ({
      type: "custom",
      kind: "app.compaction",
      writeId: `wrun_test:compaction:${value}`,
      providerMetadata: { app: { state: value } },
    });
    // A re-run step writes "running" again; readers see it once.
    const parts = [state("running"), state("running"), state("done"), ...raw];
    const chunks = await collect(parts);
    expect(
      metadataChunks(chunks)
        .filter((entry) => entry?.compaction !== undefined)
        .map((entry) => entry?.compaction),
    ).toEqual(["running", "done"]);
    const message = await assembleMessage(source(parts), decoration);
    expect(message?.metadata?.compaction).toBe("done");
    expect(message?.metadata?.status).toBe("completed");
  });

  it("streams a summary run as a row of its own, never as the answer", async () => {
    const end = { status: "completed", compaction: "done" };
    const chunks = await collect(
      [
        {
          type: "custom",
          kind: "app.compacted",
          writeId: "wrun_test:compacted",
          providerMetadata: { app: end },
        },
      ],
      0,
      { compacting: true },
    );
    expect(chunks[0]).toMatchObject({
      type: "start",
      messageId: "compaction:wrun_test",
      messageMetadata: {
        status: "streaming",
        compaction: "running",
        summaryOf: decoration.messageId,
      },
    });
    expect(chunks).toContainEqual({
      type: "message-metadata",
      messageMetadata: end,
    });
  });

  it("sizes the context by the latest call, not the turn's sum", async () => {
    const metadata = metadataChunks(await collect(raw));
    // Call one: 12 + 1610 + 180 in, 49 out of which 12 thinking.
    // Call two: 12 + 1970 + 180 in, 46 out. Not their sum (4061).
    expect(
      metadata.slice(0, 2).map((entry) => entry?.usage?.contextTokens),
    ).toEqual([1839, 2208]);
  });

  it("dates the answer when its run ended, a continued one again", async () => {
    const finishedAt = 1_766_000_000_000;
    const parts = raw.map((part) =>
      part.type === "custom"
        ? {
            ...part,
            providerMetadata: {
              app: {
                ...(part.providerMetadata as { app: object }).app,
                finishedAt,
              },
            },
          }
        : part,
    );
    const first = await assembleMessage(source(parts), decoration);
    expect(first?.metadata?.sentAt).toBe(finishedAt);
    const continued = await assembleMessage(source(parts), decoration, {
      id: decoration.messageId,
      role: "assistant",
      parts: [],
      metadata: { sentAt: finishedAt - 60_000 },
    });
    expect(continued?.metadata?.sentAt).toBe(finishedAt);
  });

  it("ends with the run's context size and reasoning durations", async () => {
    const parts = raw.map((part) => {
      if (part.type !== "custom") {
        return part;
      }
      const app = (part.providerMetadata as { app: object }).app;
      return {
        ...part,
        providerMetadata: {
          app: { ...app, contextTokens: 2208, reasoningMs: [1234] },
        },
      };
    });
    const final = metadataChunks(await collect(parts)).at(-1);
    expect(final?.usage?.contextTokens).toBe(2208);
    expect(final?.reasoningMs).toEqual([1234]);
    const message = await assembleChunks(await collect(parts));
    expect(message?.metadata?.reasoningMs).toEqual([1234]);
  });

  it("carries credits live from each call and final from the run", async () => {
    let call = 0;
    const parts = raw.map((part) => {
      const app = (part.providerMetadata as { app?: Record<string, unknown> })
        ?.app;
      if (part.type === "model-call-end" && app) {
        call += 1;
        return {
          ...part,
          providerMetadata: { app: { ...app, creditMicros: call * 100 } },
        };
      }
      if (part.type === "custom" && app) {
        return {
          ...part,
          providerMetadata: {
            app: {
              ...app,
              usage: { ...(app.usage as object), creditMicros: 999 },
            },
          },
        };
      }
      return part;
    });
    const metadata = metadataChunks(await collect(parts));
    expect(metadata.map((entry) => entry?.usage?.creditMicros)).toEqual([
      100, 300, 999,
    ]);
    const base = {
      inputNoCacheTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      reasoningTokens: 0,
      costNanoUsd: 0,
      creditMicros: 50,
      modelCalls: 1,
      toolCalls: 0,
    };
    const continued = metadataChunks(await collect(parts, 0, { base }));
    expect(continued.map((entry) => entry?.usage?.creditMicros)).toEqual([
      150, 350, 1049,
    ]);
    // Same chunk count with or without credits.
    expect((await collect(parts)).length).toBe((await collect(raw)).length);
  });

  it("adds a continued message's earlier usage", async () => {
    const base = {
      inputNoCacheTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 7,
      reasoningTokens: 0,
      costNanoUsd: 1000,
      modelCalls: 1,
      toolCalls: 0,
    };
    const plain = metadataChunks(await collect(raw)).at(-1)?.usage;
    const continued = metadataChunks(await collect(raw, 0, { base })).at(
      -1,
    )?.usage;
    expect(continued?.outputTokens).toBe((plain?.outputTokens ?? 0) + 7);
    expect(continued?.modelCalls).toBe((plain?.modelCalls ?? 0) + 1);
  });

  it("counts only the kept execution of a re-run model step", async () => {
    const chunks = await collect(withRerun());
    expect(chunks.filter((chunk) => chunk.type === "reset-step").length).toBe(
      3,
    );
    const live = metadataChunks(chunks).filter(
      (entry) => entry?.status === undefined,
    );
    // Second call's live metadata: the re-run's usage (999) plus call two.
    expect(live.at(-1)?.usage?.modelCalls).toBe(2);
    expect(live.at(-1)?.usage?.outputTokens).toBeGreaterThan(999);
    // And it still resumes at every index.
    for (let index = 0; index <= chunks.length; index += 3) {
      expect(await collect(withRerun(), index)).toEqual(chunks.slice(index));
    }
  });

  it("delivers a model error as failed metadata, never as an error chunk", async () => {
    const parts = raw.filter((part) => part.type !== "custom");
    const end = parts.findIndex((part) => part.type === "model-call-end");
    const attemptId = parts[0]?.attemptId;
    const failing = [
      ...parts.slice(0, end),
      {
        type: "error",
        error: {
          name: "ChatModelError",
          message: "[chat-error kind=rate-limited retry-after=9] slow down",
        },
        attemptId,
      },
    ];
    const chunks = await collect(failing);
    expect(chunks.some((chunk) => chunk.type === "error")).toBe(false);
    expect(metadataChunks(chunks).at(-1)).toEqual({
      status: "failed",
      error: {
        kind: "rate-limited",
        message: "Claude is receiving too many requests right now.",
        retryAfter: 9,
      },
    });
  });
});

describe("assembleMessage", () => {
  it("builds exactly the message a client reading the stream builds", async () => {
    const saved = await assembleMessage(source(raw), decoration);
    const live = await assembleChunks(await collect(raw));
    expect(saved).toEqual(live);
    expect(saved?.id).toBe(decoration.messageId);
    expect(saved?.parts.map((part) => part.type)).toEqual([
      "step-start",
      "reasoning",
      "text",
      "tool-getCurrentTime",
      "step-start",
      "text",
    ]);
    expect(saved?.metadata?.status).toBe("completed");
  });

  it("is the same when the client was cut and reconnected anywhere", async () => {
    const full = await collect(raw);
    const whole = await assembleChunks(full);
    for (const cut of [1, 5, 17, full.length - 3]) {
      const resumed = [...full.slice(0, cut), ...(await collect(raw, cut))];
      expect(await assembleChunks(resumed)).toEqual(whole);
    }
  });
});
