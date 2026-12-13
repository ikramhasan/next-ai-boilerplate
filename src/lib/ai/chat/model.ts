import type { CompatibleLanguageModel } from "@ai-sdk/workflow";
import { resolveAttachments } from "./attachment-loader";
import { ATTACHMENT_REF_PATTERN } from "./attachment-ref";
import { toPortableError } from "./errors";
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
 * - meters the call: every provider call that completes writes a
 *   `model_call` row (tokens, served model, cost, timing), including calls
 *   whose output the runtime later discards.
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
    let result: ModelStreamResult;
    try {
      result = await this.inner(call);
    } catch (error) {
      throw toPortableError(error);
    }
    const headers = result.response?.headers ?? {};
    const requestId =
      headers["request-id"] ?? headers["x-request-id"] ?? undefined;
    return {
      ...result,
      stream: portableErrors(result.stream).pipeThrough(
        meterStream(this.spec, startedAt, requestId),
      ),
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

/**
 * Classify errors where their details still exist (see `toPortableError`):
 * `error` parts and a failing stream both carry a plain Error afterwards.
 */
function portableErrors(
  source: ReadableStream<ModelStreamPart>,
): ReadableStream<ModelStreamPart> {
  const reader = source.getReader();
  return new ReadableStream<ModelStreamPart>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
        } else if (value.type === "error") {
          controller.enqueue({ ...value, error: toPortableError(value.error) });
        } else {
          controller.enqueue(value);
        }
      } catch (error) {
        controller.error(toPortableError(error));
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

/**
 * Passes every part through and, when the provider reports usage, records
 * the call. The insert runs before `finish` is released, so it is done
 * before the model step completes.
 */
function meterStream(
  spec: ChatModelSpec,
  startedAt: number,
  requestId: string | undefined,
): TransformStream<ModelStreamPart, ModelStreamPart> {
  let responseId: string | undefined;
  let servedModelId: string | undefined;
  let firstOutputAt: number | undefined;
  return new TransformStream({
    async transform(part, controller) {
      if (part.type === "response-metadata") {
        responseId = part.id ?? responseId;
        servedModelId = part.modelId ?? servedModelId;
      } else if (
        firstOutputAt === undefined &&
        (part.type === "text-delta" ||
          part.type === "reasoning-delta" ||
          part.type === "tool-input-start")
      ) {
        firstOutputAt = Date.now();
      }
      if (part.type !== "finish") {
        controller.enqueue(part);
        return;
      }
      const served = servedModelId ?? spec.modelId;
      const finishedAt = Date.now();
      const { recordModelCall } = await import("./meter");
      const recorded = await recordModelCall({
        spec,
        finish: part,
        responseId,
        requestId,
        servedModelId: served,
        startedAt,
        firstOutputAt,
        finishedAt,
      }).catch((error: unknown) => {
        console.error("[chat] could not record a model call", error);
        return null;
      });
      // The stream pipeline reads these from the step's `model-call-end`
      // to show live cost and timing.
      controller.enqueue({
        ...part,
        providerMetadata: {
          ...part.providerMetadata,
          app: {
            servedModelId: served,
            costNanoUsd: recorded?.costNanoUsd ?? null,
            latencyMs: finishedAt - startedAt,
            ...(firstOutputAt === undefined
              ? {}
              : { timeToFirstTokenMs: firstOutputAt - startedAt }),
          },
        },
      });
    },
  });
}

export function createChatLanguageModel(
  spec: ChatModelSpec,
): CompatibleLanguageModel {
  return new ChatLanguageModel(spec);
}
