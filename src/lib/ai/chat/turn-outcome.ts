import type { WorkflowAgentStreamResult } from "@ai-sdk/workflow";
import type { StopCondition, ToolSet } from "ai";
import { RUN_MAX_WINDOW_SHARE } from "@/lib/ai/limits";
import { MODELS, type ModelId } from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { isAbortError, mapChatError, refusalError } from "./errors";
import type { TurnOutcome } from "./turn-steps";

/*
 * How a finished agent loop ends the turn. Pure; runs in the workflow.
 *
 * The agent returns normally when the answer is not done: at a stop
 * condition (`MAX_STEPS_PER_RUN`, `contextNearlyFull`), at `max_tokens`, and
 * on a timeout (`RUN_TIMEOUTS`), reported only through `onAbort`. None may pass
 * for a finished answer. With work to keep, the turn is `completed` with a
 * finish reason other than "stop", which the UI words (`cutShortOf` in
 * `types.ts`); with none, it failed.
 */

export type Settled<TOOLS extends ToolSet> =
  | {
      ok: true;
      result: WorkflowAgentStreamResult<TOOLS>;
      /** The agent gave up on its own (`onAbort`): a timeout, or a stop. */
      aborted: boolean;
    }
  | { ok: false; error: unknown };

/**
 * Stop before the conversation outgrows the model's window: it is
 * compacted only between turns, and the summary call must still fit.
 */
export function contextNearlyFull(modelId: string): StopCondition<ToolSet> {
  const window = MODELS[modelId as ModelId]?.contextWindow;
  return ({ steps }) =>
    window !== undefined &&
    (steps.at(-1)?.usage.inputTokens ?? 0) >= window * RUN_MAX_WINDOW_SHARE;
}

export function outcomeOf<TOOLS extends ToolSet>(
  settled: Settled<TOOLS>,
  {
    stopped,
    continuing,
  }: {
    /** The user pressed stop. */
    stopped: boolean;
    /** The run continues a message (an approval, answers): work to keep. */
    continuing: boolean;
  },
): TurnOutcome {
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
  // Timed out in the answer's first model call: nothing to continue from.
  // (A retry answers from the start, so never when a tool may have run.)
  if (settled.aborted && result.steps.length === 0 && !continuing) {
    return {
      status: "failed",
      finishReason: result.finishReason,
      error: mapChatError(new Error("The model call timed out.")),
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
  // A call with an invalid input (cut off at `max_tokens`, say) asked nothing.
  const answered = new Set(
    lastStep?.content.flatMap((part) =>
      part.type === "tool-result" ? [part.toolCallId] : [],
    ),
  );
  const awaitingInput = lastStep?.content.some(
    (part) =>
      part.type === "tool-call" &&
      part.toolName === ASK_USER_TOOL &&
      !part.invalid &&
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
