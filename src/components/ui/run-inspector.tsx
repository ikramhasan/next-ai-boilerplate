"use client";

import dynamic from "next/dynamic";
import { Suspense, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";

// Run inspector: what happened behind a whole chat. On desktop it is a 512px
// side sheet, on phones a bottom drawer (swipe down to close); the choice is
// from `useIsMobile`.
//
// - Summary: a 2×2 (4-up from `sm`) grid of stats on `fill` tiles, 12px
//   radius: duration, tokens, cost, steps, over every turn. 11px muted
//   labels over 15px medium tabular values.
// - Turns: one row per turn (every version of an answer is one), named by
//   what the user wrote, with its time, length, cost and failures. The last
//   one starts open.
// - Timeline, inside a turn: the Trace vocabulary (18px `foreground/7` step
//   marks, a 1px `muted/26` rail between them, dashed after a running step,
//   `danger` marks for errors, `primary-soft` for the running one). Each
//   step is a row button: the title (model or tool name) in 14px at 86%
//   foreground, its duration right-aligned in 12px tabular figures, and a
//   12px muted line of facts under it (what the call was about, tokens,
//   cost, how it ended). A 2px waterfall bar under the facts shows where the
//   step sat in the turn. Rows expand (Disclosure motion) into the token
//   breakdown, latency and finish reason, or the tool's input and output.
//   Panels mount only while open, so 40 steps cost 40 rows.
// - Payloads: fetched when their row opens, in a CodeBlock `sm` in a 320px
//   scroll box. Up to 24 KB is highlighted; the first 120 lines show, and
//   "Show more" adds 500 at a time ("Show all" at the end), so a 200 KB
//   output never renders at once.
//
// `<RunInspector open onOpenChange url />` reads `<url>` (`ChatRunDetails`)
// each time it opens and `<url>/tools/<id>` (`RunToolPayload`) for a call.
//
// Only admins open it: the panel and everything in it load on the first
// opening (`run-inspector-panel.tsx`), so no one else downloads them.

/**
 * - `interrupted`: a model call cut off (stop, crash) before the provider
 *   reported its usage. It was billed; its output tokens are unknown.
 * - `waiting`: a tool call that waits for the user.
 * - `skipped`: a tool call that never ran (declined, unanswered).
 */
type RunStepStatus =
  | "running"
  | "success"
  | "error"
  | "retried"
  | "interrupted"
  | "waiting"
  | "skipped";

interface RunModelStep {
  type: "model";
  id: string;
  /** The model this call went to. */
  model: string;
  /** What it was for, when not the answer. */
  purpose?: "title" | "compaction" | "transcription";
  status: RunStepStatus;
  /** Retry number, from 1. Shown when above 1 or when the step was retried. */
  attempt?: number;
  /** Milliseconds from the start of the turn. Drives the waterfall bar. */
  offsetMs?: number;
  durationMs?: number;
  timeToFirstTokenMs?: number;
  inputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
  /** `null` is an unknown price. */
  cost?: number | null;
  /** "stop", "tool-calls", "length", "content-filter", "error"… */
  finishReason?: string;
  /** The provider's request id. */
  requestId?: string;
  error?: string;
  /**
   * For an interrupted call: `partial` when its input counts are known
   * (the response had started), `unknown` when nothing is.
   */
  usage?: "partial" | "unknown";
}

interface RunToolStep {
  type: "tool";
  id: string;
  /** Tool name. */
  name: string;
  /** What the call was about: a query, an address, a server and its tool. */
  target?: string;
  status: RunStepStatus;
  /** Why it waits or never ran. */
  note?: string;
  /** The user approved it. */
  approved?: boolean;
  attempt?: number;
  offsetMs?: number;
  durationMs?: number;
  /** What the providers behind it charged. */
  cost?: number | null;
  /** `lazy`: input and output are fetched when the row opens. */
  payload?: "lazy";
  /** The input, as an object (pretty-printed as JSON) or text. */
  input?: unknown;
  output?: unknown;
  error?: string;
}

/** Something that happened beside the model and tool calls. */
interface RunEventStep {
  type: "event";
  id: string;
  /**
   * `memory`: the user's saved memories went along with the message.
   * `requests`: paid requests to connected apps, by kind (`name`).
   */
  event: "memory" | "requests";
  status: "success";
  offsetMs?: number;
  durationMs?: undefined;
  name?: string;
  unit?: "request" | "page" | "call" | "token";
  units?: number;
  cost?: number | null;
}

/** What ended a run early (not a call of its own). */
interface RunErrorStep {
  type: "error";
  id: string;
  /** The model the run asked for. */
  model: string;
  status: "error";
  offsetMs?: number;
  durationMs?: undefined;
  error: string;
  /** What the provider said about it. */
  errorDetail?: string;
}

type RunStep = RunModelStep | RunToolStep | RunEventStep | RunErrorStep;

interface RunData {
  model?: string;
  requestedModel?: string;
  durationMs?: number;
  totalTokens?: number;
  cost?: number | null;
  currency?: string;
  /** Model calls without a known price (not in `cost`). */
  unpricedCalls?: number;
  /** Model calls cut off before reporting usage (counted in `steps`). */
  interruptedCalls?: number;
  steps: RunStep[];
}

/** One turn: an answer (every version is one), or a summary on demand. */
interface RunTurn extends RunData {
  id: string;
  /** The start of what the user wrote. */
  prompt?: string;
  /** ISO time. */
  startedAt: string;
  trigger: "submit" | "regenerate" | "approval" | "answer" | "compact";
  effort: string;
  /** Tools ran without asking (the user's permission mode). */
  bypass: boolean;
}

interface ChatRunDetails {
  /** Oldest first. */
  turns: RunTurn[];
}

interface RunToolPayload {
  input?: unknown;
  output?: unknown;
}

interface RunInspectorProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the details are read; null while no chat was picked. */
  url: string | null;
  /** The chat's title, under the panel's own. */
  description?: string | null;
  /** Null when there is nothing to show for the answer. */
  fetcher?: (url: string) => Promise<Response | null>;
}

const RunInspectorPanel = dynamic(() =>
  import("./run-inspector-panel").then((m) => m.RunInspectorPanel),
);

/**
 * The panel, rendered (and its code fetched) from the first opening on, so
 * it can animate out. Sheet or drawer is known here, before it opens.
 */
function RunInspector(props: RunInspectorProps) {
  const isMobile = useIsMobile();
  const [opened, setOpened] = useState(props.open);
  if (props.open && !opened) {
    setOpened(true);
  }
  return opened || props.open ? (
    <Suspense fallback={null}>
      <RunInspectorPanel {...props} isMobile={isMobile} />
    </Suspense>
  ) : null;
}

export {
  type ChatRunDetails,
  type RunData,
  type RunErrorStep,
  type RunEventStep,
  RunInspector,
  type RunInspectorProps,
  type RunModelStep,
  type RunStep,
  type RunStepStatus,
  type RunToolPayload,
  type RunToolStep,
  type RunTurn,
};
