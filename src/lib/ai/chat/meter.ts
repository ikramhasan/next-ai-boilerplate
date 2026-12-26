import { getStepMetadata, getWorkflowMetadata } from "workflow";
import type { StoppedOutput } from "@/lib/credits/math";
import type { ChatModelSpec } from "./model";
import type { ModelFinishPart } from "./model-types";
import type { CallTiming } from "./usage-store";

/*
 * Metering of one provider call (`model_call`), called from the chat
 * model's `doStream` inside a model step, where these run inline. The
 * `"use step"` directive only keeps their bodies, and the database client
 * they import, out of the workflow bundle.
 *
 * The row's key is `<run>:<step>:<attempt>`: one row per step execution.
 * A step the runtime re-ran after a crash is a new, separately billed
 * provider call and gets its own row; `beginModelCall` marks the dead
 * execution's row `interrupted`.
 */

/** Before the request: the `started` row. Returns the call's key. */
export async function beginModelCall(input: {
  spec: ChatModelSpec;
  startedAt: number;
  /** The call's input, estimated: a summary's is charged from the start. */
  estimatedInputTokens?: number;
}): Promise<string> {
  "use step";
  const { workflowRunId } = getWorkflowMetadata();
  const { stepId, attempt } = getStepMetadata();
  const { startModelCall } = await import("./usage-store");
  return startModelCall({
    identity: { runId: workflowRunId, stepId, attempt },
    ...input,
  });
}

/** The response started: record its input-side usage. */
export async function meterResponseStart(input: {
  callKey: string;
  servedModelId: string;
  responseId: string | undefined;
  rawUsage: unknown;
}): Promise<void> {
  "use step";
  const { recordResponseStart } = await import("./usage-store");
  await recordResponseStart(input);
}

/** The provider reported usage: final tokens and cost. */
export async function meterCompletion(input: {
  callKey: string;
  finish: ModelFinishPart;
  servedModelId: string;
  responseId: string | undefined;
  requestId: string | undefined;
  timing: CallTiming;
}): Promise<{ costNanoUsd: number | null; creditMicros: number }> {
  "use step";
  const { completeModelCall } = await import("./usage-store");
  return completeModelCall(input);
}

/**
 * Cut off before usage arrived (stop, stream error). `output`: what was
 * streamed until then (characters, streaming time, the call's cap), charged
 * as estimated output tokens.
 */
export async function meterInterruption(input: {
  callKey: string;
  requestId: string | undefined;
  timing: CallTiming;
  output: StoppedOutput;
  /** The call's estimated input, for when the provider reported none. */
  estimatedInputTokens?: number;
}): Promise<void> {
  "use step";
  const { interruptModelCall } = await import("./usage-store");
  await interruptModelCall(input);
}

/** Refused before the response started: not billed, so no row. */
export async function meterRefusal(callKey: string): Promise<void> {
  "use step";
  const { abandonModelCall } = await import("./usage-store");
  await abandonModelCall(callKey);
}
