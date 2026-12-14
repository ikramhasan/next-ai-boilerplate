import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { getWorkflowMetadata, getWritable } from "workflow";
import { getRun } from "workflow/api";
import type { MappedChatError } from "./errors";
import { emptyUsage, type RunEnd } from "./metadata";
import type { ChatModelSpec } from "./model";
import type { StreamDecoration } from "./stream";
import type { ChatUIMessage } from "./types";

/*
 * The chat turn's own steps (the model and tool steps come from the agent).
 * Database code is imported inside the step bodies, so none of it reaches
 * the workflow bundle.
 */

/** `onStepEnd`: flag the model call whose output the agent kept. */
export async function recordStepEnd(input: {
  responseId: string | undefined;
  stepNumber: number;
}): Promise<void> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { markCallKept, waitForRun } = await import("./usage-store");
  await waitForRun(workflowRunId);
  await markCallKept({ runId: workflowRunId, ...input });
}

export interface TurnOutcome {
  status: RunEnd["status"];
  finishReason?: string;
  error?: MappedChatError;
}

export interface FinalizeTurnInput {
  chatId: string;
  assistantMessageId: string;
  outcome: TurnOutcome;
  decoration: StreamDecoration;
  /** The stored message an approval run continues. */
  continueFrom?: ChatUIMessage;
}

/**
 * End the turn: write the run's final metadata (billed totals, status,
 * error) to its stream and close it, then read the whole stream back
 * through the client pipeline and save the message exactly as a client
 * assembled it, with its tool calls, the run row and the chat's active-run
 * pointer. Idempotent: a re-run finds the stream closed and repeats only
 * the upserts.
 */
export async function finalizeTurn(input: FinalizeTurnInput): Promise<{
  status: RunEnd["status"];
}> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const store = await import("./turn-store");
  const { RUN_END_KIND, assembleMessage } = await import("./stream");
  const runEnd = (await store.chatStillExists(input.chatId))
    ? await store.buildRunEnd(workflowRunId, input.outcome, input.continueFrom)
    : { status: input.outcome.status, usage: emptyUsage() };

  const writable = getWritable<ModelCallStreamPart>();
  try {
    const writer = writable.getWriter();
    await writer.write({
      type: "custom",
      kind: RUN_END_KIND,
      writeId: `${workflowRunId}:run-end`,
      providerMetadata: { app: JSON.parse(JSON.stringify(runEnd)) },
    } as unknown as ModelCallStreamPart);
    writer.releaseLock();
    await writable.close();
  } catch (error) {
    // Already closed by an earlier execution of this step.
    console.info("[chat] run stream already closed", workflowRunId, error);
  }

  if (!(await store.chatStillExists(input.chatId))) {
    // Deleted while the run finished: nothing left to save it into.
    return { status: input.outcome.status };
  }
  const toolCallIds = new Set<string>();
  const raw = getRun(workflowRunId).getReadable<ModelCallStreamPart>({
    startIndex: 0,
  });
  const message = await assembleMessage(
    raw.pipeThrough(collectToolCallIds(toolCallIds)),
    input.decoration,
    input.continueFrom,
  );
  if (!message) {
    throw new Error(`Run ${workflowRunId} produced no message.`);
  }
  await store.saveTurn({
    runId: workflowRunId,
    chatId: input.chatId,
    message,
    runEnd,
    error: input.outcome.error,
    toolCallIds,
  });
  return { status: runEnd.status };
}

function collectToolCallIds(
  ids: Set<string>,
): TransformStream<ModelCallStreamPart, ModelCallStreamPart> {
  return new TransformStream({
    transform(part, controller) {
      const toolCallId = (part as { toolCallId?: unknown }).toolCallId;
      const id = (part as { id?: unknown; type: string }).type.startsWith(
        "tool-input",
      )
        ? (part as { id?: unknown }).id
        : toolCallId;
      if (typeof id === "string") {
        ids.add(id);
      }
      controller.enqueue(part);
    },
  });
}

/**
 * Name a new chat with the cheap title model, from the first user message.
 * Runs alongside the answer, so it never delays it; its model call is
 * metered into the same run (purpose `title`).
 */
export async function generateChatTitle(input: {
  chatId: string;
  userText: string;
  spec: ChatModelSpec;
}): Promise<void> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { writeChatTitle } = await import("./title");
  await writeChatTitle({ ...input, runId: workflowRunId });
}
