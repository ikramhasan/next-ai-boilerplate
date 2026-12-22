import type { WorkflowAgentStreamResult } from "@ai-sdk/workflow";
import type { ToolSet } from "ai";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";
import { isAbortError, mapChatError, refusalError } from "./errors";
import type { TurnOutcome } from "./turn-steps";

/*
 * How a finished agent loop ends the turn. Pure; runs in the workflow.
 *
 * The agent returns normally in three cases where the answer is not done:
 * the step limit (`MAX_STEPS_PER_RUN`), `max_tokens`, and a timeout
 * (`RUN_TIMEOUTS`), which it reports only through `onAbort`. None may pass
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

export function outcomeOf<TOOLS extends ToolSet>(
  settled: Settled<TOOLS>,
  stopped: boolean,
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
  // Timed out in its first model call: nothing to continue from.
  if (settled.aborted && result.steps.length === 0) {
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
