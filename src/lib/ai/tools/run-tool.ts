import { getStepMetadata, getWorkflowMetadata } from "workflow";
import type { ChatToolName } from "./schemas";

/** What a tool's implementation may use. */
export interface ToolContext {
  /** The signed-in user the run belongs to (from our run row, not input). */
  userId: string;
  chatId: string;
  runId: string;
  /** The assistant message the call appears in. */
  messageId: string;
  /** Stable across re-runs: key every side effect on it. */
  toolCallId: string;
  toolName: ChatToolName;
  /** This execution of the step (1, then 2 after a crash or retry). */
  attempt: number;
  /** The user's IANA time zone when the turn started, null if unknown. */
  timeZone: string | null;
}

/**
 * The body of every tool step: records the call in `tool_call` (input,
 * output or error, duration, how many times the step ran) around the tool's
 * own work. Call it from inside a `"use step"` function, see
 * `current-time.ts`.
 *
 * Tool steps are at-least-once: a crash or a retry runs them again with the
 * same `toolCallId`. Read-only tools need nothing more; a tool with a side
 * effect must make it idempotent on `toolCallId` (see `send-note.ts`).
 */
export async function runTool<Output>(
  toolName: ChatToolName,
  input: unknown,
  toolCallId: string,
  work: (context: ToolContext) => Promise<Output>,
  /**
   * For a call that takes several steps (`mcp-call.ts`): what this one
   * leaves to record. `null`: the call goes on, nothing is over yet.
   */
  recorded: (output: Output) => { output: unknown } | null = (output) => ({
    output,
  }),
): Promise<Output> {
  const { workflowRunId } = getWorkflowMetadata();
  const { attempt } = getStepMetadata();
  const context = await recordToolStart({
    runId: workflowRunId,
    toolCallId,
    toolName,
    input,
    attempt,
  });
  const startedAt = Date.now();
  try {
    const output = await work(context);
    const finished = recorded(output);
    if (finished) {
      await recordToolEnd({
        runId: workflowRunId,
        toolCallId,
        ok: true,
        output: finished.output,
        durationMs: Date.now() - startedAt,
      });
    }
    return output;
  } catch (error) {
    await recordToolEnd({
      runId: workflowRunId,
      toolCallId,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    });
    throw error;
  }
}

// Called inside the tool's step, where they run inline; `"use step"` keeps
// the database code out of the workflow bundle.

async function recordToolStart(
  input: Parameters<typeof import("./tool-store").startToolCall>[0],
): Promise<ToolContext> {
  "use step";
  const { startToolCall } = await import("./tool-store");
  return startToolCall(input);
}

async function recordToolEnd(
  input: { runId: string; toolCallId: string; durationMs: number } & (
    | { ok: true; output: unknown }
    | { ok: false; error: string }
  ),
): Promise<void> {
  "use step";
  const { failToolCall, finishToolCall } = await import("./tool-store");
  if (input.ok) {
    await finishToolCall(input);
  } else {
    await failToolCall(input);
  }
}
