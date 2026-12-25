import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import type { ModelMessage } from "ai";
import { getWorkflowMetadata, getWritable } from "workflow";
import type { Effort } from "@/lib/ai/models";
import type { ChatToolFeatures } from "@/lib/ai/tools/schemas";
import { log } from "@/lib/log";
import type { ChatModelSpec } from "./model";

/*
 * The steps of a "Compact now" run (`src/workflows/compact-chat.ts`). Server
 * code is imported inside the step bodies, so none of it reaches the
 * workflow bundle.
 */

/**
 * Have Claude summarize `messages` and store the summary for the answer
 * they end with. The end reads what was stored, so this returns nothing.
 */
export async function summarizeChat(input: {
  chatId: string;
  messageId: string;
  messages: ModelMessage[];
  spec: ChatModelSpec;
  features: ChatToolFeatures;
  effort: Effort;
  warmCache: boolean;
  abortSignal: AbortSignal;
}): Promise<void> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { compactionRecorded } = await import("./compact-now-store");
  if (!(await compactionRecorded(workflowRunId, input.abortSignal))) {
    return;
  }
  const { runCompaction } = await import("./compaction-run");
  await runCompaction({ ...input, runId: workflowRunId, atAnswer: true });
}

/**
 * Save how the run ended and free the chat, then tell its readers and close
 * its stream. A re-run finds the stream closed and repeats only the writes.
 */
export async function finishCompaction(input: {
  chatId: string;
  messageId: string;
  features: ChatToolFeatures;
  stopped: boolean;
}): Promise<void> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { chatStillExists } = await import("./turn-store");
  const { endCompaction } = await import("./compact-now-store");
  const { COMPACTED_KIND } = await import("./stream");
  const end = (await chatStillExists(input.chatId))
    ? await endCompaction({ ...input, runId: workflowRunId })
    : null;
  const writable = getWritable<ModelCallStreamPart>();
  try {
    const writer = writable.getWriter();
    await writer.write({
      type: "custom",
      kind: COMPACTED_KIND,
      writeId: `${workflowRunId}:compacted`,
      providerMetadata: {
        app: JSON.parse(JSON.stringify(end ?? { status: "stopped" })),
      },
    } as unknown as ModelCallStreamPart);
    writer.releaseLock();
    await writable.close();
  } catch (error) {
    log.info("[chat] run stream already closed", workflowRunId, error);
  }
}
