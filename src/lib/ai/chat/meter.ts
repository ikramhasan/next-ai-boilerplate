import { getStepMetadata, getWorkflowMetadata } from "workflow";
import type { ChatModelSpec } from "./model";
import type { ModelFinishPart } from "./model-types";

export interface ModelCallRecord {
  spec: ChatModelSpec;
  finish: ModelFinishPart;
  responseId: string | undefined;
  requestId: string | undefined;
  servedModelId: string;
  startedAt: number;
  firstOutputAt: number | undefined;
  finishedAt: number;
}

/**
 * Record one completed provider call (`model_call`), with its cost.
 *
 * Called from inside a model step (the chat model's stream), where it runs
 * inline; the `"use step"` directive only keeps this body, and the database
 * client it imports, out of the workflow bundle. Idempotent per step
 * execution: the key is `<run>:<step>:<attempt>`, so a replayed insert does
 * nothing, while a step the runtime re-ran (a new, separately billed
 * provider call) gets its own row.
 */
export async function recordModelCall(
  record: ModelCallRecord,
): Promise<{ costNanoUsd: number | null }> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { stepId, attempt } = getStepMetadata();
  const { insertModelCall } = await import("./usage-store");
  return insertModelCall({
    ...record,
    runId: workflowRunId,
    stepId,
    attempt,
  });
}
