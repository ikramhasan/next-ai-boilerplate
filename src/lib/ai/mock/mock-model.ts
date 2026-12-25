import { APICallError } from "ai";
import type {
  ModelCallOptions,
  ModelStreamPart,
  ModelStreamResult,
} from "@/lib/ai/chat/model-types";
import {
  chunkText,
  detectScenario,
  failureOf,
  lastSnapshotBlock,
  MOCK_MESSAGE_TOKENS,
  MOCK_PREFIX_TOKENS,
  MOCK_UNCACHED_TOKENS,
  type MockFailure,
  type MockPrompt,
  type MockScript,
  type MockUsage,
  mockSummary,
  mockTitle,
  mockTitleUsage,
  mockTokens,
  mockUsage,
  scriptFor,
  serverToolOf,
  withoutSnapshotBlocks,
} from "./scenarios";

/*
 * The mock Claude (AI_MOCK=true): streams the scripts in `scenarios.ts` with
 * Claude's stream shape (reasoning with a signature, text, tool input
 * deltas, usage with cache reads and writes, Anthropic-shaped errors). It
 * runs inside the chat model wrapper, so attachments arrive as loaded bytes
 * and every call is metered exactly like a real one.
 */

type PromptMessage = ModelCallOptions["prompt"][number];

function textOf(message: PromptMessage | undefined): string {
  if (message?.role !== "user") {
    return "";
  }
  return message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ");
}

function attachmentsOf(message: PromptMessage | undefined) {
  if (message?.role !== "user") {
    return [];
  }
  const files: MockPrompt["attachments"] = [];
  for (const part of message.content) {
    if (part.type === "file") {
      const bytes =
        part.data.type === "data" && part.data.data instanceof Uint8Array
          ? part.data.data.byteLength
          : -1;
      files.push({
        filename: part.filename ?? "file",
        bytes,
        mediaType: part.mediaType,
      });
    }
  }
  return files;
}

function toolResultOf(message: PromptMessage | undefined): {
  denied: boolean;
  text: string;
  toolName?: string;
} {
  if (message?.role !== "tool") {
    return { denied: false, text: "" };
  }
  for (const part of message.content) {
    if (part.type === "tool-result") {
      const output = part.output;
      if (output.type === "execution-denied") {
        return { denied: true, text: "", toolName: part.toolName };
      }
      const value = "value" in output ? output.value : "";
      return {
        denied: false,
        text: typeof value === "string" ? value : JSON.stringify(value),
        toolName: part.toolName,
      };
    }
  }
  return { denied: false, text: "" };
}

/** Tool results after the last user message: the tool loop's progress. */
function toolResultsSinceUser(messages: PromptMessage[]): number {
  const lastUserIndex = messages.findLastIndex(
    (message) => message.role === "user",
  );
  return messages
    .slice(lastUserIndex + 1)
    .reduce(
      (count, message) =>
        message.role === "tool"
          ? count +
            message.content.filter((part) => part.type === "tool-result").length
          : count,
      0,
    );
}

/** The last memory snapshot block in the prompt's user messages. */
function memoryBlockOf(messages: PromptMessage[]): string | undefined {
  for (const message of messages.toReversed()) {
    const block = lastSnapshotBlock(textOf(message));
    if (block) {
      return block;
    }
  }
  return undefined;
}

/** The summary a compacted prompt starts with (`compaction.ts`). */
function summaryOf(messages: PromptMessage[]): string | undefined {
  const first = messages[0];
  if (first?.role !== "assistant") {
    return undefined;
  }
  for (const part of first.content) {
    if (
      part.type === "text" &&
      part.providerOptions?.anthropic?.type === "compaction"
    ) {
      return part.text;
    }
  }
  return undefined;
}

export function readMockPrompt(
  prompt: ModelCallOptions["prompt"],
  tools?: ModelCallOptions["tools"],
): MockPrompt {
  const messages = prompt.filter((message) => message.role !== "system");
  const lastUser = messages.findLast((message) => message.role === "user");
  const last = messages.at(-1);
  const toolResult = toolResultOf(last);
  const memoryBlock = memoryBlockOf(messages);
  const summary = summaryOf(messages);
  const serverTool = serverToolOf(textOf(lastUser));
  return {
    // The app's snapshot is not the user's words: never a trigger.
    scenario: detectScenario(withoutSnapshotBlocks(textOf(lastUser))),
    afterTool: last?.role === "tool",
    denied: toolResult.denied,
    messageCount: messages.length,
    attachments: attachmentsOf(lastUser),
    toolResult: toolResult.text,
    ...(toolResult.toolName ? { toolName: toolResult.toolName } : {}),
    toolResults: toolResultsSinceUser(messages),
    ...(memoryBlock ? { memoryBlock } : {}),
    ...(summary ? { summary } : {}),
    ...(serverTool ? { serverTool } : {}),
    // Missing when the caller does not say (tests): offered.
    ...(tools
      ? {
          memoryTools: tools.some(
            (tool) => tool.type === "function" && tool.name === "saveMemory",
          ),
        }
      : {}),
  };
}

const API_URL = "https://api.anthropic.com/v1/messages";

function anthropicError(
  status: number,
  type: string,
  message: string,
  headers: Record<string, string> = {},
): APICallError {
  return new APICallError({
    message,
    url: API_URL,
    requestBodyValues: {},
    statusCode: status,
    responseHeaders: { "request-id": `req_mock_${random()}`, ...headers },
    responseBody: JSON.stringify({ type: "error", error: { type, message } }),
    // Not retried, so tests and the UI see the error at once. Real 429/529s
    // are retried by the AI SDK (maxRetries) before they surface.
    isRetryable: false,
    data: { type: "error", error: { type, message } },
  });
}

function failure(kind: MockFailure): Error {
  switch (kind) {
    case "rate-limit":
      return anthropicError(
        429,
        "rate_limit_error",
        "Number of request tokens has exceeded your per-minute rate limit.",
        { "retry-after": "30" },
      );
    case "overloaded":
      return anthropicError(529, "overloaded_error", "Overloaded");
    case "context-length":
      return anthropicError(
        400,
        "invalid_request_error",
        "prompt is too long: 1048576 tokens > 1000000 maximum",
      );
    case "spend-limit":
      return anthropicError(
        400,
        "invalid_request_error",
        "Your credit balance is too low to access the Anthropic API.",
      );
    default:
      return new APICallError({
        message: "Cannot connect to API: fetch failed",
        url: API_URL,
        requestBodyValues: {},
        cause: new TypeError("fetch failed"),
        isRetryable: false,
      });
  }
}

function random(): string {
  return Math.random().toString(36).slice(2, 10);
}

function finishPart(
  usage: MockUsage,
  finishReason: { unified: string; raw: string | undefined },
): ModelStreamPart {
  return {
    type: "finish",
    finishReason: finishReason as Extract<
      ModelStreamPart,
      { type: "finish" }
    >["finishReason"],
    usage: {
      inputTokens: {
        total: usage.input,
        noCache: usage.noCache,
        cacheRead: usage.cacheRead,
        cacheWrite: usage.cacheWrite,
      },
      outputTokens: {
        total: usage.output,
        text: usage.text,
        reasoning: usage.reasoning,
      },
      raw: {
        input_tokens: usage.noCache,
        cache_read_input_tokens: usage.cacheRead,
        cache_creation_input_tokens: usage.cacheWrite,
        cache_creation: {
          ephemeral_5m_input_tokens: usage.cacheWrite,
          ephemeral_1h_input_tokens: 0,
        },
        output_tokens: usage.output,
        service_tier: "standard",
      },
    },
    providerMetadata: {
      anthropic: {
        cacheCreationInputTokens: usage.cacheWrite,
        stopSequence: null,
        mock: true,
      },
    },
  };
}

/**
 * What Anthropic's provider emits for `message_start`: the response's id
 * and model, and the input-side usage (final at that point).
 */
function messageStartPart(
  id: string,
  modelId: string,
  usage: MockUsage,
): ModelStreamPart {
  return {
    type: "custom",
    kind: "anthropic.message_start",
    providerMetadata: {
      anthropic: {
        id,
        model: modelId,
        usage: {
          input_tokens: usage.noCache,
          cache_read_input_tokens: usage.cacheRead,
          cache_creation_input_tokens: usage.cacheWrite,
          cache_creation: {
            ephemeral_5m_input_tokens: usage.cacheWrite,
            ephemeral_1h_input_tokens: 0,
          },
          output_tokens: 1,
          service_tier: "standard",
        },
      },
    },
  };
}

function scriptParts(
  script: MockScript,
  messageCount: number,
  modelId: string,
): ModelStreamPart[] {
  const id = random();
  const usage = mockUsage(messageCount, script);
  const servedModelId = script.servedModelId ?? modelId;
  const parts: ModelStreamPart[] = [
    { type: "stream-start", warnings: [] },
    {
      type: "response-metadata",
      id: `msg_mock_${id}`,
      modelId: servedModelId,
      timestamp: new Date(),
    },
    messageStartPart(`msg_mock_${id}`, servedModelId, usage),
  ];
  if (script.reasoning) {
    parts.push({ type: "reasoning-start", id: "r0" });
    for (const chunk of chunkText(script.reasoning, 4)) {
      parts.push({ type: "reasoning-delta", id: "r0", delta: chunk });
    }
    parts.push({
      type: "reasoning-end",
      id: "r0",
      providerMetadata: { anthropic: { signature: `mock-signature-${id}` } },
    });
  }
  if (script.chunks.length > 0) {
    parts.push({ type: "text-start", id: "t0" });
    for (const chunk of script.chunks) {
      parts.push({ type: "text-delta", id: "t0", delta: chunk });
    }
    parts.push({ type: "text-end", id: "t0" });
  }
  if (script.toolCall) {
    const toolCallId = `toolu_mock_${id}`;
    const json = JSON.stringify(script.toolCall.input);
    parts.push({
      type: "tool-input-start",
      id: toolCallId,
      toolName: script.toolCall.toolName,
    });
    for (let index = 0; index < json.length; index += 12) {
      parts.push({
        type: "tool-input-delta",
        id: toolCallId,
        delta: json.slice(index, index + 12),
      });
    }
    parts.push({ type: "tool-input-end", id: toolCallId });
    parts.push({
      type: "tool-call",
      toolCallId,
      toolName: script.toolCall.toolName,
      input: json,
    });
  }
  if (script.streamError) {
    parts.push({
      type: "error",
      error: { type: "overloaded_error", message: "Overloaded" },
    });
  }
  if (script.stall) {
    return parts;
  }
  parts.push(
    finishPart(usage, {
      unified: script.streamError ? "error" : script.finishReason,
      raw: script.streamError ? undefined : script.rawFinishReason,
    }),
  );
  return parts;
}

function titleParts(userText: string, modelId: string): ModelStreamPart[] {
  const title = mockTitle(userText);
  const id = `msg_mock_${random()}`;
  const usage = mockTitleUsage(title);
  return [
    { type: "stream-start", warnings: [] },
    { type: "response-metadata", id, modelId, timestamp: new Date() },
    messageStartPart(id, modelId, usage),
    { type: "text-start", id: "t0" },
    { type: "text-delta", id: "t0", delta: title },
    { type: "text-end", id: "t0" },
    finishPart(usage, { unified: "stop", raw: "end_turn" }),
  ];
}

/**
 * A compaction call (`compaction: { type: "summarize" }`): one signed
 * compaction block, as `@ai-sdk/anthropic` streams it (a text part marked
 * `type: "compaction"`), and no reply. The usage has Anthropic's shape:
 * `message_start` and the top-level fields say 0, the summary is a
 * `compaction` entry of `usage.iterations` (reading the conversation's
 * cached prefix, writing its last message), and the SDK's sums take the
 * iteration's input and output but not its cache tokens
 * (`usage-iterations.ts` adds those back).
 */
function compactionParts(
  prompt: ModelCallOptions["prompt"],
  modelId: string,
): ModelStreamPart[] {
  const messages = prompt.filter((message) => message.role !== "system");
  const lastUser = messages.findLast((message) => message.role === "user");
  const summary = mockSummary(
    messages.length,
    withoutSnapshotBlocks(textOf(lastUser)),
  );
  const id = random();
  const noCache = MOCK_UNCACHED_TOKENS;
  const cacheWrite = MOCK_MESSAGE_TOKENS;
  const cacheRead =
    MOCK_PREFIX_TOKENS + (messages.length - 1) * MOCK_MESSAGE_TOKENS;
  const output = mockTokens(summary);
  const none: MockUsage = {
    noCache: 0,
    cacheRead: 0,
    cacheWrite: 0,
    input: 0,
    text: 0,
    reasoning: 0,
    output: 0,
  };
  return [
    { type: "stream-start", warnings: [] },
    {
      type: "response-metadata",
      id: `msg_mock_${id}`,
      modelId,
      timestamp: new Date(),
    },
    messageStartPart(`msg_mock_${id}`, modelId, none),
    {
      type: "text-start",
      id: "c0",
      providerMetadata: {
        anthropic: {
          type: "compaction",
          signature: `mock-compaction-signature-${id}`,
        },
      },
    },
    { type: "text-delta", id: "c0", delta: summary },
    { type: "text-end", id: "c0" },
    {
      type: "finish",
      finishReason: { unified: "other", raw: "compaction" },
      usage: {
        inputTokens: { total: noCache, noCache, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: output, text: undefined, reasoning: undefined },
        raw: {
          input_tokens: 0,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_creation: {
            ephemeral_5m_input_tokens: 0,
            ephemeral_1h_input_tokens: 0,
          },
          output_tokens: 0,
          service_tier: "standard",
          iterations: [
            {
              type: "compaction",
              input_tokens: noCache,
              output_tokens: output,
              cache_read_input_tokens: cacheRead,
              cache_creation_input_tokens: cacheWrite,
              cache_creation: {
                ephemeral_5m_input_tokens: cacheWrite,
                ephemeral_1h_input_tokens: 0,
              },
            },
          ],
        },
      },
      providerMetadata: { anthropic: { stopSequence: null, mock: true } },
    } as ModelStreamPart,
  ];
}

/** How long the mock takes to write a summary: long enough to be seen. */
const MOCK_COMPACTION_MS = 1_500;
/** The same after a `mock:slow` message: time to reload, queue or stop. */
const MOCK_SLOW_COMPACTION_MS = 20_000;

function isDelta(part: ModelStreamPart | undefined): boolean {
  return part?.type === "text-delta" || part?.type === "reasoning-delta";
}

function streamParts(
  parts: ModelStreamPart[],
  delayMs: number,
  signal: AbortSignal | undefined,
  {
    stall = false,
    firstDelayMs,
  }: {
    /** Stay open and silent after the last part (until aborted). */
    stall?: boolean;
    /** Send by the clock (`MockScript.firstDelayMs`). */
    firstDelayMs?: number | undefined;
  } = {},
): ReadableStream<ModelStreamPart> {
  let index = 0;
  const startedAt = performance.now();
  let deltas = 0;
  /** How long to wait before the next part. */
  const waitFor = (part: ModelStreamPart | undefined): number => {
    if (!isDelta(part)) {
      return 0;
    }
    if (firstDelayMs === undefined) {
      return delayMs;
    }
    const due = startedAt + firstDelayMs + deltas++ * delayMs;
    return Math.max(0, due - performance.now());
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  return new ReadableStream<ModelStreamPart>({
    start(controller) {
      signal?.addEventListener("abort", () => {
        if (timer) {
          clearTimeout(timer);
        }
        try {
          controller.error(
            signal.reason ?? new DOMException("Aborted", "AbortError"),
          );
        } catch {
          // Already closed.
        }
      });
    },
    pull(controller) {
      if (stall && index >= parts.length) {
        return;
      }
      return new Promise<void>((resolve) => {
        const part = parts[index];
        timer = setTimeout(() => {
          if (signal?.aborted) {
            resolve();
            return;
          }
          if (part === undefined) {
            controller.close();
          } else {
            controller.enqueue(part);
            index++;
          }
          resolve();
        }, waitFor(part));
      });
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
      }
    },
  });
}

/** A real summary takes a while; a stop cuts it off at once. */
async function compactionPause(options: ModelCallOptions) {
  const last = options.prompt.findLast((message) => message.role === "user");
  const slow = detectScenario(textOf(last)) === "slow";
  const signal = options.abortSignal;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      resolve,
      slow ? MOCK_SLOW_COMPACTION_MS : MOCK_COMPACTION_MS,
    );
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** `doStream` of the mock: the scripted answer for this prompt. */
export async function mockDoStream(
  options: ModelCallOptions,
  {
    modelId,
    purpose,
  }: { modelId: string; purpose: "chat" | "compaction" | "title" },
): Promise<ModelStreamResult> {
  options.abortSignal?.throwIfAborted();
  if (purpose === "compaction") {
    await compactionPause(options);
    return {
      stream: streamParts(
        compactionParts(options.prompt, modelId),
        0,
        options.abortSignal,
      ),
      response: { headers: { "request-id": `req_mock_${random()}` } },
    };
  }
  const prompt = readMockPrompt(options.prompt, options.tools ?? []);
  if (purpose === "title") {
    const messages = options.prompt.filter((m) => m.role === "user");
    return {
      stream: streamParts(
        titleParts(textOf(messages.at(-1)), modelId),
        0,
        options.abortSignal,
      ),
    };
  }
  const failed = prompt.afterTool ? null : failureOf(prompt.scenario);
  if (failed) {
    // A short pause, like a real round trip.
    await new Promise((resolve) => setTimeout(resolve, 150));
    throw failure(failed);
  }
  const script = scriptFor(prompt);
  const parts = scriptParts(script, prompt.messageCount, modelId);
  return {
    stream: streamParts(parts, script.delayMs, options.abortSignal, {
      stall: script.stall,
      firstDelayMs: script.firstDelayMs,
    }),
    response: { headers: { "request-id": `req_mock_${random()}` } },
  };
}
