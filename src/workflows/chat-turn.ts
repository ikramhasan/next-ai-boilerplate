import type { AnthropicProviderOptions } from "@ai-sdk/anthropic";
import {
  type ModelCallStreamPart,
  WorkflowAgent,
  type WorkflowAgentStreamResult,
} from "@ai-sdk/workflow";
import { isStepCount, type ModelMessage } from "ai";
import { createHook, getWorkflowMetadata, getWritable } from "workflow";
import { type ChatControl, chatHookToken } from "@/lib/ai/chat/control";
import {
  isAbortError,
  mapChatError,
  refusalError,
  STOP_REASON,
} from "@/lib/ai/chat/errors";
import type { UsageSums } from "@/lib/ai/chat/metadata";
import type { ChatModelSpec } from "@/lib/ai/chat/model";
import { chatModel } from "@/lib/ai/chat/model-factory";
import { systemInstructions } from "@/lib/ai/chat/system-prompt";
import {
  finalizeTurn,
  generateChatTitle,
  recordStepEnd,
  type TurnOutcome,
} from "@/lib/ai/chat/turn-steps";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import {
  MAX_OUTPUT_TOKENS,
  MAX_STEPS_PER_RUN,
  RUN_TIMEOUTS,
} from "@/lib/ai/limits";
import type { Effort } from "@/lib/ai/models";
import { chatToolApproval } from "@/lib/ai/tools/approval";
import { chatTools } from "@/lib/ai/tools/registry";
import {
  ASK_USER_TOOL,
  activeToolNames,
  type ChatToolFeatures,
} from "@/lib/ai/tools/schemas";
import type { ToolPermissionMode } from "@/lib/connections/types";

/*
 * One assistant turn, as a durable workflow (Workflow SDK, Postgres World).
 *
 * The run streams the agent's output into its durable stream, which every
 * reader (the POST that started it, any reconnect, the final save) replays
 * from index 0. It survives the client leaving and the server crashing: the
 * World redelivers the run to a live process, completed steps are not
 * repeated, and an interrupted model or tool step runs again.
 *
 * Started only by `startChatTurn` (src/lib/ai/chat/start-turn.ts), with the
 * chat's hook token: one active run per chat. The same hook is the stop
 * channel.
 */

export interface ChatTurnInput {
  chatId: string;
  /** The message this run writes (new, or continued after an approval). */
  assistantMessageId: string;
  /** The history up to and including the new user message (or approvals). */
  messages: ModelMessage[];
  model: ChatModelSpec;
  effort: Effort;
  /** Usage of earlier runs of the same message (approval continuations). */
  base: UsageSums | null;
  /** The stored message an approval run continues. */
  continueFrom?: ChatUIMessage;
  /** The user's text when this is the chat's first exchange (for a title). */
  titleFrom: string | null;
  /** The title model, when a title is due. */
  titleModel: ChatModelSpec | null;
  /**
   * Connections (the `COMPOSIO_*` tools and their prompt paragraph) are on
   * for this turn, decided by the server when it started. Absent in runs
   * started before connections existed: off.
   */
  connections?: boolean;
  /**
   * Memory (the `saveMemory` and `deleteMemory` tools and their prompt
   * paragraph) is on for this turn: the owner's setting, read by the server
   * when it started. Absent in runs started before memory existed: off.
   */
  memory?: boolean;
  /**
   * The owner's tool permission mode when the turn started (also on the
   * run row): `ask` or `bypass` (`approval.ts`). Absent in older runs:
   * `ask`.
   */
  permissionMode?: ToolPermissionMode;
}

type Settled =
  | { ok: true; result: WorkflowAgentStreamResult<typeof chatTools> }
  | { ok: false; error: unknown };

function outcomeOf(settled: Settled, stopped: boolean): TurnOutcome {
  if (stopped) {
    return { status: "stopped" };
  }
  if (!settled.ok) {
    return isAbortError(settled.error)
      ? { status: "stopped" }
      : { status: "failed", error: mapChatError(settled.error) };
  }
  const { result } = settled;
  if ("error" in result && result.error !== undefined) {
    return {
      status: "failed",
      finishReason: result.finishReason,
      error: mapChatError(result.error),
    };
  }
  if (result.finishReason === "content-filter") {
    return {
      status: "refused",
      finishReason: result.finishReason,
      error: refusalError(),
    };
  }
  const lastStep = result.steps.at(-1);
  // A question waits for the user like an approval does; when the model
  // asked and wanted approval in the same step, both are answered at once.
  const answered = new Set(
    lastStep?.content.flatMap((part) =>
      part.type === "tool-result" ? [part.toolCallId] : [],
    ),
  );
  const awaitingInput = lastStep?.content.some(
    (part) =>
      part.type === "tool-call" &&
      part.toolName === ASK_USER_TOOL &&
      !answered.has(part.toolCallId),
  );
  const awaitingApproval = lastStep?.content.some(
    (part) => part.type === "tool-approval-request",
  );
  let status: TurnOutcome["status"] = "completed";
  if (awaitingInput) {
    status = "awaiting-input";
  } else if (awaitingApproval) {
    status = "awaiting-approval";
  }
  return { status, finishReason: result.finishReason };
}

export async function chatTurn(input: ChatTurnInput) {
  "use workflow";

  const { workflowRunId } = getWorkflowMetadata();
  const control = createHook<ChatControl>({
    token: chatHookToken(input.chatId),
  });
  const abort = new AbortController();

  // The optional features of this run, fixed when it started (absent in
  // older runs: off). Each switches its own tools and prompt paragraph.
  const features: ChatToolFeatures = {
    connections: input.connections === true,
    memory: input.memory === true,
  };
  const agent = new WorkflowAgent({
    model: chatModel(input.model),
    instructions: systemInstructions(features),
    tools: chatTools,
    // Tools here never read the conversation; not passing it keeps every
    // tool step's stored input small.
    includeMessagesInToolExecution: false,
    experimental_toolApprovalSecret: {
      environmentVariable: "TOOL_APPROVAL_SECRET",
    },
  });

  // Name a new chat in parallel with the answer, so it never waits on it.
  const titling =
    input.titleFrom !== null && input.titleModel
      ? generateChatTitle({
          chatId: input.chatId,
          userText: input.titleFrom,
          spec: input.titleModel,
        }).then(
          () => undefined,
          () => undefined,
        )
      : Promise.resolve(undefined);

  const anthropic = {
    // Summarised thinking: without it current models stream empty reasoning.
    thinking: { type: "adaptive", display: "summarized" },
    effort: input.effort,
    // Server-side retry on another model when one refuses or is unavailable.
    fallbacks: "default",
    // Automatic caching: the breakpoint follows the end of the conversation,
    // so each turn reads the previous turn's prefix from the cache.
    cacheControl: { type: "ephemeral" },
  } satisfies AnthropicProviderOptions;

  const streaming: Promise<Settled> = agent
    .stream({
      messages: input.messages,
      writable: getWritable<ModelCallStreamPart>(),
      abortSignal: abort.signal,
      stopWhen: isStepCount(MAX_STEPS_PER_RUN),
      // The always-on tools and those of the run's features: with a feature
      // off the model sees exactly the tools it had before it existed.
      activeTools: activeToolNames(features),
      // Which calls wait for the user, per call (`approval.ts`).
      toolApproval: chatToolApproval(input.permissionMode ?? "ask"),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeout: RUN_TIMEOUTS,
      providerOptions: { anthropic },
      // `finalizeTurn` appends the run's final metadata, then closes it.
      preventClose: true,
      runtimeContext: { runId: workflowRunId },
      telemetry: {
        functionId: "chat-turn",
        includeRuntimeContext: { runId: true },
        // Prompts and outputs are stored as messages and tool calls already.
        recordInputs: false,
        recordOutputs: false,
      },
      onStepEnd: async (step) => {
        await recordStepEnd({
          responseId: step.response.id,
          stepNumber: step.stepNumber,
        });
      },
    })
    .then(
      (result): Settled => ({ ok: true, result }),
      (error: unknown): Settled => ({ ok: false, error }),
    );

  const first = await Promise.race([
    streaming.then(() => "done" as const),
    control.then((message) =>
      message.type === "stop" && message.runId === workflowRunId
        ? ("stop" as const)
        : ("ignored" as const),
    ),
  ]);
  const stopped = first === "stop";
  if (stopped) {
    abort.abort(STOP_REASON);
  }
  const outcome = outcomeOf(await streaming, stopped);

  const { status } = await finalizeTurn({
    chatId: input.chatId,
    assistantMessageId: input.assistantMessageId,
    outcome,
    decoration: {
      runId: workflowRunId,
      messageId: input.assistantMessageId,
      requestedModel: input.model.modelId,
      effort: input.effort,
      base: input.base,
    },
    ...(input.continueFrom ? { continueFrom: input.continueFrom } : {}),
  });

  await titling;
  return { status };
}
