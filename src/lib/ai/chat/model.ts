import type { CompatibleLanguageModel } from "@ai-sdk/workflow";
import { MAX_OUTPUT_TOKENS } from "@/lib/ai/limits";
import { countOutputChars, type OutputChars } from "@/lib/credits/math";
import { aboutUser, localOnly, log } from "@/lib/log";
import { anthropicProviderSettings } from "./anthropic-provider";
import { resolveAttachments } from "./attachment-loader";
import { ATTACHMENT_REF_PATTERN } from "./attachment-ref";
import { canonicalPrompt } from "./canonical-prompt";
import {
  isAbortError,
  mapChatError,
  modelErrorLogLine,
  toPortableError,
} from "./errors";
import type {
  ModelCallOptions,
  ModelStreamPart,
  ModelStreamResult,
} from "./model-types";
import {
  promptFingerprint,
  tagThinking,
  withoutStaleThinking,
} from "./thinking-binding";
import { estimatePromptTokens } from "./usage-iterations";
import { withRetries } from "./write-retry";

/*
 * The model handed to WorkflowAgent.
 *
 * WorkflowAgent stores its model in workflow storage as an argument of every
 * model step. A provider instance (`anthropic("...")`) serialises its
 * resolved headers, API key included, in plain text. This wrapper
 * serialises only `ChatModelSpec` and builds the provider inside the step,
 * reading the key from the server's environment there.
 *
 * Inside the step it also:
 * - writes tool inputs and outputs in one key order (`canonical-prompt.ts`),
 *   so a conversation is the same bytes on every request, however storage
 *   reordered them;
 * - tags each thinking block with the system prompt and tools it was made
 *   under, and leaves out the thinking made under earlier ones
 *   (`thinking-binding.ts`), so changing the prompt or a tool never breaks
 *   an existing conversation;
 * - swaps attachment references (`app-attachment://<id>`) for the stored
 *   bytes, right before the provider call, so file data never enters
 *   workflow storage;
 * - meters the call (`meter.ts`): a `model_call` row is written before the
 *   request is sent, gets the input-side usage when the response starts,
 *   and the full usage when the provider reports it. A call cut off before
 *   that (the stop button, a stream error) is recorded as `interrupted`
 *   with what was known, because Anthropic bills it all the same, and its
 *   streamed characters and streaming time are passed on so its output is
 *   charged in credits (estimated). This includes calls whose output the
 *   runtime later discards.
 * - times each reasoning block, so a reloaded answer can still say how long
 *   it thought.
 *
 * The mock model (AI_MOCK=true) runs behind the same wrapper, so attachments
 * and metering behave identically.
 *
 * Construct it through `chatModel()` in `model-factory.ts` (the Workflow SDK
 * needs serialisable classes constructed outside workflow files).
 */

export interface ChatModelSpec {
  provider: "anthropic" | "mock";
  /** The model requested; the served one can differ after a fallback. */
  modelId: string;
  /** Owner of the attachments this call may load. */
  userId: string;
  /**
   * `chat` (the answer), `compaction` (summarizing the conversation before
   * it, part of the answer) or `title`.
   */
  purpose: "chat" | "compaction" | "title";
}

// The Workflow SDK's custom-class serialisation symbols (`@workflow/serde`
// defines them with `Symbol.for`, which is what the runtime looks up).
const WORKFLOW_SERIALIZE = Symbol.for("workflow-serialize");
const WORKFLOW_DESERIALIZE = Symbol.for("workflow-deserialize");

class ChatLanguageModel implements CompatibleLanguageModel {
  static [WORKFLOW_SERIALIZE](model: ChatLanguageModel) {
    return { spec: model.spec };
  }

  static [WORKFLOW_DESERIALIZE](data: { spec: ChatModelSpec }) {
    return new ChatLanguageModel(data.spec);
  }

  readonly specificationVersion = "v4" as const;
  readonly provider: string;
  readonly modelId: string;
  readonly spec: ChatModelSpec;
  // Attachment references are passed through to `doStream`, which resolves
  // them; nothing else is ever downloaded by the SDK on our behalf.
  readonly supportedUrls: Record<string, RegExp[]> = {
    "*": [ATTACHMENT_REF_PATTERN],
  };

  constructor(spec: ChatModelSpec) {
    this.spec = spec;
    this.provider =
      spec.provider === "anthropic" ? "anthropic.messages" : "mock.messages";
    this.modelId = spec.modelId;
  }

  private async anthropic(): Promise<CompatibleLanguageModel> {
    const [{ createAnthropic }, { env }] = await Promise.all([
      import("@ai-sdk/anthropic"),
      import("@/env"),
    ]);
    return createAnthropic(anthropicProviderSettings(env))(this.spec.modelId);
  }

  doGenerate(): never {
    throw new Error("The chat model only streams.");
  }

  async doStream(options: ModelCallOptions): Promise<ModelStreamResult> {
    const startedAt = Date.now();
    const maxOutputTokens = options.maxOutputTokens ?? MAX_OUTPUT_TOKENS;
    // Same conversation, same bytes, on every request (`canonical-prompt.ts`).
    const canonical = canonicalPrompt(
      await resolveAttachments(options.prompt, this.spec.userId),
    );
    const fingerprint = await promptFingerprint({
      prompt: canonical,
      tools: options.tools,
    });
    const { prompt, dropped } = withoutStaleThinking(canonical, fingerprint);
    if (dropped > 0) {
      log.info(
        `[chat] left out ${dropped} thinking block(s) made under an earlier system prompt or tool set`,
      );
    }
    const call = { ...options, prompt };
    // Charged if the call is cut off before the provider reports its input
    // (`interruptModelCall`): a stop before the response starts, or a
    // summary, whose input is reported only when it finishes.
    const estimatedInputTokens = estimatePromptTokens(prompt);
    const meter = await import("./meter");
    const callKey = await meter.beginModelCall({
      spec: this.spec,
      startedAt,
      estimatedInputTokens,
    });
    let result: ModelStreamResult;
    try {
      result = await this.inner(call);
    } catch (error) {
      // A request cut off while waiting for the response may have been
      // processed (and billed); one the provider refused was not.
      const timing = {
        startedAt,
        firstOutputAt: undefined,
        finishedAt: Date.now(),
        reasoningMs: [],
      };
      await (isAbortError(error) || options.abortSignal?.aborted
        ? meter.meterInterruption({
            callKey,
            requestId: undefined,
            timing,
            // No response started: no output to estimate.
            output: { ascii: 0, other: 0, streamedMs: 0, maxOutputTokens },
            estimatedInputTokens,
          })
        : meter.meterRefusal(callKey)
      ).catch((meterError: unknown) => {
        log.error("[chat] could not record a model call", meterError);
      });
      throw failure(this.spec, error);
    }
    const headers = result.response?.headers ?? {};
    const requestId =
      headers["request-id"] ?? headers["x-request-id"] ?? undefined;
    return {
      ...result,
      stream: meteredStream(result.stream, {
        callKey,
        spec: this.spec,
        startedAt,
        requestId,
        maxOutputTokens,
        fingerprint,
        estimatedInputTokens,
        abortSignal: options.abortSignal,
      }),
    };
  }

  private async inner(call: ModelCallOptions): Promise<ModelStreamResult> {
    if (this.spec.provider === "anthropic") {
      return (await this.anthropic()).doStream(call);
    }
    const { mockDoStream } = await import("@/lib/ai/mock/mock-model");
    return mockDoStream(call, {
      modelId: this.spec.modelId,
      purpose: this.spec.purpose,
    });
  }
}

/** Anthropic's `custom` part with the usage of `message_start`. */
const MESSAGE_START_KIND = "anthropic.message_start";

interface MeterContext {
  callKey: string;
  spec: ChatModelSpec;
  startedAt: number;
  requestId: string | undefined;
  /** The call's `max_tokens` (caps a stopped call's output estimate). */
  maxOutputTokens: number;
  /** The call's system prompt and tools (`thinking-binding.ts`). */
  fingerprint: string;
  /** The call's input, estimated (charged if it is cut off unreported). */
  estimatedInputTokens: number;
  /** Aborted by the stop button or by a timeout (`RUN_TIMEOUTS`). */
  abortSignal: AbortSignal | undefined;
}

/** Whether the call was given up on for taking too long, not stopped. */
function timedOut(signal: AbortSignal | undefined): boolean {
  const reason: unknown = signal?.reason;
  return (
    typeof reason === "object" &&
    reason !== null &&
    (reason as { name?: unknown }).name === "TimeoutError"
  );
}

function logMeterError(error: unknown) {
  log.error("[chat] could not record a model call", error);
}

/** A failed call for error tracking: its kind, not what the provider said. */
class ModelCallError extends Error {
  constructor(kind: string) {
    super(`The model call failed: ${kind}.`);
    // Failures of different kinds are different issues.
    this.name = `ModelCallError(${kind})`;
  }
}

/**
 * Log a failed call with what the provider said (status, host, error type
 * and its message: server log only), then classify it (`toPortableError`,
 * which keeps the message out of the run row). A stop is not a failure.
 */
function failure(spec: ChatModelSpec, error: unknown): unknown {
  if (!isAbortError(error)) {
    log.error(
      `[chat] model call failed (${spec.modelId}, ${spec.purpose})`,
      localOnly(modelErrorLogLine(error)),
      aboutUser(spec.userId),
      new ModelCallError(mapChatError(error).kind),
    );
  }
  return toPortableError(error);
}

/**
 * Follows one call's stream and keeps its `model_call` row current. The
 * final write (completion or interruption) finishes before `finish` or the
 * stream's end is released, so it is done before the model step completes;
 * the response-start write runs alongside and is awaited by it.
 */
class CallMeter {
  private responseId: string | undefined;
  private servedModelId: string | undefined;
  private firstOutputAt: number | undefined;
  private readonly reasoningStarts = new Map<string, number>();
  private readonly reasoningMs: number[] = [];
  private responseStart: Promise<void> = Promise.resolve();
  private ended = false;
  /**
   * Characters of output streamed so far (text, reasoning, tool input), and
   * when the response started (`message_start`): what an interrupted call
   * is charged on, since the provider never reports its output usage.
   */
  private readonly outputChars: OutputChars = { ascii: 0, other: 0 };
  private responseStartedAt: number | undefined;
  /** When the provider last sent anything. */
  private lastPartAt: number | undefined;

  constructor(private readonly context: MeterContext) {}

  private get served(): string {
    return this.servedModelId ?? this.context.spec.modelId;
  }

  private timing(finishedAt: number) {
    // A block still open when the call ends ran until then.
    const reasoningMs = [...this.reasoningMs];
    for (const index of this.reasoningStarts.values()) {
      const started = reasoningMs[index] ?? finishedAt;
      reasoningMs[index] = Math.max(0, finishedAt - started);
    }
    return {
      startedAt: this.context.startedAt,
      firstOutputAt: this.firstOutputAt,
      finishedAt,
      reasoningMs,
    };
  }

  /** The part to pass on, or null to drop it. */
  async observe(part: ModelStreamPart): Promise<ModelStreamPart | null> {
    const now = Date.now();
    this.lastPartAt = now;
    switch (part.type) {
      case "response-metadata":
        this.responseId = part.id ?? this.responseId;
        this.servedModelId = part.modelId ?? this.servedModelId;
        return part;
      case "custom":
        return part.kind === MESSAGE_START_KIND
          ? this.onResponseStart(part, now)
          : part;
      case "reasoning-start":
        // Until it ends, the slot holds the start time.
        this.reasoningStarts.set(part.id, this.reasoningMs.length);
        this.reasoningMs.push(now);
        break;
      case "reasoning-end": {
        const index = this.reasoningStarts.get(part.id);
        if (index !== undefined) {
          this.reasoningMs[index] = now - (this.reasoningMs[index] ?? now);
          this.reasoningStarts.delete(part.id);
        }
        break;
      }
      case "finish":
        return this.onFinish(part, now);
      case "text-delta":
      case "reasoning-delta":
      case "tool-input-delta":
        countOutputChars(part.delta, this.outputChars);
        break;
      default:
        break;
    }
    if (
      this.firstOutputAt === undefined &&
      (part.type === "text-delta" ||
        part.type === "reasoning-delta" ||
        part.type === "tool-input-start")
    ) {
      this.firstOutputAt = now;
    }
    return part;
  }

  /**
   * Record the input-side usage without holding the stream up; the
   * completion or interruption waits for it. The part itself is dropped:
   * only the meter reads it.
   */
  private onResponseStart(
    part: Extract<ModelStreamPart, { type: "custom" }>,
    now: number,
  ) {
    this.responseStartedAt ??= now;
    const anthropic = part.providerMetadata?.anthropic as
      | { id?: unknown; model?: unknown; usage?: unknown }
      | undefined;
    if (typeof anthropic?.model === "string") {
      this.servedModelId = anthropic.model;
    }
    if (typeof anthropic?.id === "string") {
      this.responseId = anthropic.id;
    }
    const meterResponseStart = import("./meter").then((meter) =>
      meter.meterResponseStart({
        callKey: this.context.callKey,
        servedModelId: this.served,
        responseId: this.responseId,
        rawUsage: anthropic?.usage,
      }),
    );
    this.responseStart = meterResponseStart.catch(logMeterError);
    return null;
  }

  private async onFinish(
    part: Extract<ModelStreamPart, { type: "finish" }>,
    finishedAt: number,
  ): Promise<ModelStreamPart> {
    this.ended = true;
    await this.responseStart;
    const { meterCompletion } = await import("./meter");
    const recorded = await withRetries(() =>
      meterCompletion({
        callKey: this.context.callKey,
        finish: part,
        servedModelId: this.served,
        responseId: this.responseId,
        requestId: this.context.requestId,
        timing: this.timing(finishedAt),
      }),
    ).catch((error: unknown) => {
      // Still failing: the row keeps its input-side charge only.
      logMeterError(error);
      return null;
    });
    // The stream pipeline reads these from the step's `model-call-end`
    // to show live cost and timing.
    return {
      ...part,
      providerMetadata: {
        ...part.providerMetadata,
        app: {
          servedModelId: this.served,
          costNanoUsd: recorded?.costNanoUsd ?? null,
          creditMicros: recorded?.creditMicros ?? null,
          latencyMs: finishedAt - this.context.startedAt,
          ...(this.firstOutputAt === undefined
            ? {}
            : {
                timeToFirstTokenMs: this.firstOutputAt - this.context.startedAt,
              }),
        },
      },
    };
  }

  /** The stream ended, failed or was cancelled before `finish`. */
  async interrupt(): Promise<void> {
    if (this.ended) {
      return;
    }
    this.ended = true;
    const cutAt = Date.now();
    // Streaming time runs from the response's start; without one, from the
    // first output; with neither, nothing streamed.
    const streamStart = this.responseStartedAt ?? this.firstOutputAt;
    // A timeout is charged up to the last part: the silence it waited
    // through is the provider's failure, not output.
    const streamEnd = timedOut(this.context.abortSignal)
      ? (this.lastPartAt ?? cutAt)
      : cutAt;
    await this.responseStart;
    const { meterInterruption } = await import("./meter");
    await meterInterruption({
      callKey: this.context.callKey,
      requestId: this.context.requestId,
      timing: this.timing(cutAt),
      output: {
        ...this.outputChars,
        streamedMs: streamStart === undefined ? 0 : streamEnd - streamStart,
        maxOutputTokens: this.context.maxOutputTokens,
      },
      estimatedInputTokens: this.context.estimatedInputTokens,
    }).catch(logMeterError);
  }
}

/**
 * The provider's stream, metered, with errors logged and classified where
 * their details still exist (see `failure`): `error` parts and a failing
 * stream both carry a plain Error afterwards.
 */
function meteredStream(
  source: ReadableStream<ModelStreamPart>,
  context: MeterContext,
): ReadableStream<ModelStreamPart> {
  const reader = source.getReader();
  const meter = new CallMeter(context);
  return new ReadableStream<ModelStreamPart>({
    async pull(controller) {
      // A pull that enqueues nothing is not called again, so read on past
      // dropped parts.
      for (;;) {
        let next: ReadableStreamReadResult<ModelStreamPart>;
        try {
          next = await reader.read();
        } catch (error) {
          await meter.interrupt();
          controller.error(failure(context.spec, error));
          return;
        }
        if (next.done) {
          await meter.interrupt();
          controller.close();
          return;
        }
        const observed = await meter.observe(next.value);
        if (observed !== null) {
          const part = tagThinking(observed, context.fingerprint);
          controller.enqueue(
            part.type === "error"
              ? { ...part, error: failure(context.spec, part.error) }
              : part,
          );
          return;
        }
      }
    },
    async cancel(reason) {
      await reader.cancel(reason).catch(() => undefined);
      await meter.interrupt();
    },
  });
}

export function createChatLanguageModel(
  spec: ChatModelSpec,
): CompatibleLanguageModel {
  return new ChatLanguageModel(spec);
}
