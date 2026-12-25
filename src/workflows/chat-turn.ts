import type { AnthropicProviderOptions } from "@ai-sdk/anthropic";
import { type ModelCallStreamPart, WorkflowAgent } from "@ai-sdk/workflow";
import { isStepCount, type ModelMessage } from "ai";
import { createHook, getWorkflowMetadata, getWritable } from "workflow";
import {
  type CompactionBlock,
  compactionMessage,
  type TurnCompaction,
} from "@/lib/ai/chat/compaction";
import { type ChatControl, chatHookToken } from "@/lib/ai/chat/control";
import { STOP_REASON } from "@/lib/ai/chat/errors";
import type { UsageSums } from "@/lib/ai/chat/metadata";
import type { ChatModelSpec } from "@/lib/ai/chat/model";
import { chatModel } from "@/lib/ai/chat/model-factory";
import { systemInstructions } from "@/lib/ai/chat/system-prompt";
import {
  contextNearlyFull,
  outcomeOf,
  type Settled,
} from "@/lib/ai/chat/turn-outcome";
import {
  compactConversation,
  finalizeTurn,
  generateChatTitle,
  recordStepEnd,
  type TurnOutcome,
} from "@/lib/ai/chat/turn-steps";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { MAX_OUTPUT_TOKENS, RUN_TIMEOUTS } from "@/lib/ai/limits";
import type { Effort } from "@/lib/ai/models";
import { chatToolApproval } from "@/lib/ai/tools/approval";
import { chatTools } from "@/lib/ai/tools/registry";
import { activeToolNames, type ChatToolFeatures } from "@/lib/ai/tools/schemas";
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
  /**
   * The history up to and including the new user message (or approvals),
   * from the branch's latest summary on (`compaction.ts`).
   */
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
   * The user's own MCP servers (the server tools and their prompt
   * paragraph) are on for this turn: they had one switched on when it
   * started. Absent in runs started before these existed: off.
   */
  servers?: boolean;
  /**
   * The owner's tool permission mode when the turn started (also on the
   * run row): `ask` or `bypass` (`approval.ts`). Absent in older runs:
   * `ask`.
   */
  permissionMode?: ToolPermissionMode;
  /**
   * Compaction, decided by the server when the turn started: `new`
   * summarizes every message before the last one (the turn's user message)
   * before answering, `kept` marks an answer whose history already starts
   * from that message's summary. Absent: neither (older runs too).
   */
  compaction?: TurnCompaction;
  /**
   * The run's step limit (`MAX_STEPS_PER_RUN` when it started), so a deploy
   * that changes it never changes a replay. Absent in older runs: 20.
   */
  maxSteps?: number;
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
    servers: input.servers === true,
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

  // Save the message and end the run's stream (`finalizeTurn`).
  const finish = (outcome: TurnOutcome) =>
    finalizeTurn({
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

  // The first control message: a stop for this run, or something else.
  const stopRequested = control.then((message) =>
    message.type === "stop" && message.runId === workflowRunId
      ? ("stop" as const)
      : ("ignored" as const),
  );

  // A turn past the threshold first replaces everything before its user
  // message with Claude's summary. Without one it reads the whole history.
  // A stop while the summary is written ends the turn at once: the chat is
  // released, and the summary finishes in the background (it is stored for
  // that message, so a regeneration starts from it).
  let messages = input.messages;
  let summarizing: Promise<unknown> = Promise.resolve();
  const last = messages.at(-1);
  if (input.compaction && last?.role === "user") {
    const summary = compactConversation({
      chatId: input.chatId,
      compaction: input.compaction,
      messages: input.compaction.mode === "new" ? messages.slice(0, -1) : [],
      spec: { ...input.model, purpose: "compaction" },
      features,
      effort: input.effort,
    });
    summarizing = summary.then(
      () => undefined,
      () => undefined,
    );
    type Raced =
      { stop: true } | { stop: false; block: CompactionBlock | null };
    const summarized = summary.then((block): Raced => ({ stop: false, block }));
    const raced = await Promise.race([
      summarized,
      stopRequested.then((message): Raced | Promise<Raced> =>
        message === "stop" ? { stop: true } : summarized,
      ),
    ]);
    if (raced.stop) {
      control.dispose();
      const { status } = await finish({ status: "stopped" });
      await Promise.all([summarizing, titling]);
      return { status };
    }
    if (raced.block) {
      messages = [compactionMessage(raced.block), last];
    }
  }

  // A timeout ends the agent without an error: it says so only here.
  let aborted = false;
  const streaming: Promise<Settled<typeof chatTools>> = agent
    .stream({
      messages,
      writable: getWritable<ModelCallStreamPart>(),
      abortSignal: abort.signal,
      stopWhen: [
        isStepCount(input.maxSteps ?? 20),
        contextNearlyFull(input.model.modelId),
      ],
      // The always-on tools and those of the run's features: with a feature
      // off the model sees exactly the tools it had before it existed.
      activeTools: activeToolNames(features),
      // Which calls wait for the user, per call (`approval.ts`).
      toolApproval: chatToolApproval(input.permissionMode ?? "ask"),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      timeout: RUN_TIMEOUTS,
      providerOptions: { anthropic },
      onAbort: () => {
        aborted = true;
      },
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
      (result): Settled<typeof chatTools> => ({ ok: true, result, aborted }),
      (error: unknown): Settled<typeof chatTools> => ({ ok: false, error }),
    );

  const first = await Promise.race([
    streaming.then(() => "done" as const),
    stopRequested,
  ]);
  const stopped = first === "stop";
  if (stopped) {
    abort.abort(STOP_REASON);
  }
  const outcome = outcomeOf(await streaming, {
    stopped,
    continuing: input.continueFrom !== undefined,
  });

  const { status } = await finish(outcome);

  await Promise.all([summarizing, titling]);
  return { status };
}
