import type { CompatibleLanguageModel } from "@ai-sdk/workflow";
import { resolveAttachments } from "./attachment-loader";
import { ATTACHMENT_REF_PATTERN } from "./attachment-ref";
import { isAbortError, toPortableError } from "./errors";
import type {
  ModelCallOptions,
  ModelStreamPart,
  ModelStreamResult,
} from "./model-types";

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
 * - swaps attachment references (`app-attachment://<id>`) for the stored
 *   bytes, right before the provider call, so file data never enters
 *   workflow storage;
 * - meters the call (`meter.ts`): a `model_call` row is written before the
 *   request is sent, gets the input-side usage when the response starts,
 *   and the full usage when the provider reports it. A call cut off before
 *   that (the stop button, a stream error) is recorded as `interrupted`
 *   with what was known, because Anthropic bills it all the same. This
 *   includes calls whose output the runtime later discards.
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
  purpose: "chat" | "title";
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
    return createAnthropic({
      apiKey: env.ANTHROPIC_API_KEY,
      baseURL: env.ANTHROPIC_BASE_URL,
    })(this.spec.modelId);
  }

  doGenerate(): never {
    throw new Error("The chat model only streams.");
  }

  async doStream(options: ModelCallOptions): Promise<ModelStreamResult> {
    const startedAt = Date.now();
    const prompt = await resolveAttachments(options.prompt, this.spec.userId);
    const call = { ...options, prompt };
    const meter = await import("./meter");
    const callKey = await meter.beginModelCall({ spec: this.spec, startedAt });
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
        ? meter.meterInterruption({ callKey, requestId: undefined, timing })
        : meter.meterRefusal(callKey)
      ).catch((meterError: unknown) => {
        console.error("[chat] could not record a model call", meterError);
      });
      throw toPortableError(error);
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
}

function logMeterError(error: unknown) {
  console.error("[chat] could not record a model call", error);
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
    switch (part.type) {
      case "response-metadata":
        this.responseId = part.id ?? this.responseId;
        this.servedModelId = part.modelId ?? this.servedModelId;
        return part;
      case "custom":
        return part.kind === MESSAGE_START_KIND
          ? this.onResponseStart(part)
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
  private onResponseStart(part: Extract<ModelStreamPart, { type: "custom" }>) {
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
    const recorded = await meterCompletion({
      callKey: this.context.callKey,
      finish: part,
      servedModelId: this.served,
      responseId: this.responseId,
      requestId: this.context.requestId,
      timing: this.timing(finishedAt),
    }).catch((error: unknown) => {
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
    await this.responseStart;
    const { meterInterruption } = await import("./meter");
    await meterInterruption({
      callKey: this.context.callKey,
      requestId: this.context.requestId,
      timing: this.timing(Date.now()),
    }).catch(logMeterError);
  }
}

/**
 * The provider's stream, metered, with errors classified where their
 * details still exist (see `toPortableError`): `error` parts and a failing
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
          controller.error(toPortableError(error));
          return;
        }
        if (next.done) {
          await meter.interrupt();
          controller.close();
          return;
        }
        const part = await meter.observe(next.value);
        if (part !== null) {
          controller.enqueue(
            part.type === "error"
              ? { ...part, error: toPortableError(part.error) }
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
