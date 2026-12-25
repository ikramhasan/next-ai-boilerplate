import { createHook, sleep } from "workflow";
import type { CallStep } from "@/lib/mcp/calls";
import { inputHookToken } from "@/lib/mcp/input-hook";
import {
  MAX_MCP_INPUT_ROUNDS,
  MCP_TASK_POLL,
  MCP_TIMEOUTS,
} from "@/lib/mcp/limits";
import { runTool } from "./run-tool";
import type { CallServerToolInput, CallServerToolOutput } from "./schemas";

/*
 * `callServerTool`: call one tool on the user's own MCP server.
 *
 * Not a step itself but a piece of the workflow, because a call can outlive
 * any request: the server may ask the user something, or answer with a
 * task that takes minutes. In between the run sleeps (it costs nothing and
 * survives a restart), and each contact with the server is a step
 * (`src/lib/mcp/calls.ts`, where the rules are).
 */

/** What a step should do (the workflow never holds more than this). */
type Move =
  | { do: "start" }
  | { do: "answer"; round: number; expired: boolean }
  | { do: "follow"; expired: boolean }
  | { do: "stop" };

interface CallOptions {
  toolCallId: string;
  abortSignal?: AbortSignal;
}

async function callServerToolStep(
  input: CallServerToolInput,
  options: CallOptions,
  move: Move,
): Promise<CallStep> {
  "use step";
  return runTool(
    "callServerTool",
    input,
    options.toolCallId,
    async (context) => {
      const calls = await import("@/lib/mcp/calls");
      switch (move.do) {
        case "start":
          return calls.startCall(context, input, options.abortSignal);
        case "answer":
          return calls.resumeCall(context, input, move, options.abortSignal);
        case "follow":
          return calls.followTask(context, move, options.abortSignal);
        default:
          return calls.stopCall(context);
      }
    },
    (step) => (step.kind === "done" ? { output: step.output } : null),
  );
}

/** The run looks for the answer itself this often, should a wake-up be lost. */
const LOOK_AGAIN_MS = 30_000;

/** Resolves when the user stops the answer; never without a signal. */
function whenStopped(signal: AbortSignal | undefined): Promise<"stopped"> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve("stopped");
    }
    signal?.addEventListener("abort", () => resolve("stopped"), {
      once: true,
    });
  });
}

/** Between two steps: how long the call has waited, and for what. */
class Waiting {
  private round = 0;
  private forUser = 0;
  private forTask = 0;
  private pause = 0;
  private readonly toolCallId: string;
  private readonly stopped: Promise<"stopped">;

  constructor(toolCallId: string, stopped: Promise<"stopped">) {
    this.toolCallId = toolCallId;
    this.stopped = stopped;
  }

  /** Sleep until the user answered, or it is time to look. */
  async answer(still: boolean): Promise<Move> {
    if (!still) {
      // A new question: its own round, and its own time to answer.
      this.round++;
      this.forUser = 0;
    }
    const hook = createHook<null>({ token: inputHookToken(this.toolCallId) });
    const woke = await Promise.race([
      hook.then(() => "answered" as const),
      sleep(LOOK_AGAIN_MS).then(() => "looking" as const),
      this.stopped,
    ]);
    hook.dispose();
    if (woke === "stopped") {
      return { do: "stop" };
    }
    this.forUser += woke === "looking" ? LOOK_AGAIN_MS : 0;
    return {
      do: "answer",
      round: this.round,
      expired:
        this.forUser >= MCP_TIMEOUTS.input || this.round > MAX_MCP_INPUT_ROUNDS,
    };
  }

  /** Sleep until the task is worth asking about. */
  async task({ waitMs, soon }: { waitMs: number; soon?: true }): Promise<Move> {
    if (soon) {
      this.pause = 0;
    }
    // Often at first, then rarely, never more often than it asked for.
    this.pause = Math.min(
      Math.max(waitMs, this.pause * 1.5),
      MCP_TASK_POLL.max,
    );
    const woke = await Promise.race([
      sleep(this.pause).then(() => "due" as const),
      this.stopped,
    ]);
    this.forTask += this.pause;
    return woke === "stopped"
      ? { do: "stop" }
      : {
          do: "follow",
          // A server that asks and asks gets no more time by it.
          expired:
            this.forTask >= MCP_TIMEOUTS.task ||
            this.round > MAX_MCP_INPUT_ROUNDS,
        };
  }
}

export async function callServerTool(
  input: CallServerToolInput,
  { toolCallId, abortSignal }: CallOptions,
): Promise<CallServerToolOutput> {
  const options: CallOptions = {
    toolCallId,
    ...(abortSignal ? { abortSignal } : {}),
  };
  const waiting = new Waiting(toolCallId, whenStopped(abortSignal));
  let step = await callServerToolStep(input, options, { do: "start" });
  while (step.kind !== "done") {
    const move =
      step.kind === "input"
        ? await waiting.answer(step.still === true)
        : await waiting.task(step);
    step = await callServerToolStep(input, options, move);
  }
  return step.output;
}
