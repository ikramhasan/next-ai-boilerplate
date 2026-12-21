"use client";

import { cn } from "cn";
import { ListTreeIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useState,
} from "react";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";

// Run inspector: the trace of one assistant turn. On desktop it is a 512px
// side sheet, on phones a bottom drawer (swipe down to close); the choice is
// made when it opens, from `useIsMobile`.
//
// - Summary: a 2×2 (4-up from `sm`) grid of stats on `fill` tiles, 12px
//   radius: duration, tokens, cost, steps. 11px muted labels over 15px
//   medium tabular values. The model (and the requested one when another
//   answered) sits above it.
// - Timeline: the Trace vocabulary (18px `foreground/7` step marks, a 1px
//   `muted/26` rail between them, dashed after a running step, `danger` marks
//   for errors, `primary-soft` for the running one). Each step is a row
//   button: the title (model or tool name) in 14px at 86% foreground, its
//   duration right-aligned in 12px tabular figures, and a 12px muted line of
//   facts under it (tokens · cost · finish reason, or the tool's status).
//   A 2px waterfall bar under the facts shows where the step sat in the run.
//   Rows expand (Disclosure motion) into the token breakdown, latency and
//   finish reason, or the tool's input and output. Panels mount only while
//   open, so 40 steps cost 40 rows.
// - Payloads: CodeBlock `sm` in a 320px scroll box. Up to 24 KB is
//   highlighted; the first 120 lines show, and "Show more" adds 500 at a time
//   ("Show all" at the end), so a 200 KB output never renders at once.
//
// Composition:
//   <RunInspector>
//     <RunInspectorTrigger />          (footer action)
//     <RunInspectorContent title="Run details">
//       <RunInspectorSummary run={run} />
//       <RunInspectorTimeline>
//         {run.steps.map((step) => <RunInspectorStep key={step.id} step={step} />)}
//       </RunInspectorTimeline>
//     </RunInspectorContent>
//   </RunInspector>
//
// `<RunInspectorSteps run={run} />` renders the summary and the timeline in
// one go.
//
// Only admins open it: the panel and everything in it load on the first
// opening (`run-inspector-panel.tsx`), so no one else downloads them.

// `interrupted`: a model call cut off (stop, crash) before the provider
// reported its usage. It was billed; its output tokens are unknown.
type RunStepStatus =
  | "running"
  | "success"
  | "error"
  | "retried"
  | "interrupted";

interface RunModelStep {
  type: "model";
  id: string;
  /** The model this call went to. */
  model: string;
  status: RunStepStatus;
  /** Retry number, from 1. Shown when above 1 or when the step was retried. */
  attempt?: number;
  /** Milliseconds from the start of the run. Drives the waterfall bar. */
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
  status: RunStepStatus;
  attempt?: number;
  offsetMs?: number;
  durationMs?: number;
  /** The input, as an object (pretty-printed as JSON) or text. */
  input?: unknown;
  output?: unknown;
  error?: string;
}

type RunStep = RunModelStep | RunToolStep;

interface RunData {
  model?: string;
  requestedModel?: string;
  durationMs?: number;
  totalTokens?: number;
  cost?: number | null;
  currency?: string;
  /** Model calls cut off before reporting usage (counted in `steps`). */
  interruptedCalls?: number;
  steps: RunStep[];
}

// ---------------------------------------------------------------- root ----

interface RunInspectorContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const RunInspectorContext = createContext<RunInspectorContextValue>({
  open: false,
  setOpen: () => {},
});

function RunInspector({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  children,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [uncontrolled, setUncontrolled] = useState(defaultOpen);
  const open = openProp ?? uncontrolled;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setUncontrolled(next);
    onOpenChange?.(next);
  };
  return (
    <RunInspectorContext value={{ open, setOpen }}>
      {children}
    </RunInspectorContext>
  );
}

// The footer action that opens the inspector.
function RunInspectorTrigger({
  onClick,
  children,
  "aria-label": ariaLabel,
  ...props
}: ComponentProps<typeof ChatMessageAction>) {
  const { open, setOpen } = use(RunInspectorContext);
  const t = useTranslations("usage.runInspector");
  return (
    <ChatMessageAction
      data-slot="run-inspector-trigger"
      aria-label={ariaLabel ?? t("title")}
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={(event) => {
        onClick?.(event);
        setOpen(true);
      }}
      {...props}
    >
      {children ?? <ListTreeIcon />}
    </ChatMessageAction>
  );
}

const RunInspectorPanel = dynamic(() =>
  import("./run-inspector-panel").then((m) => m.RunInspectorPanel),
);

// The panel: a side sheet from `md`, a bottom drawer below. Rendered (and
// its code fetched) from the first opening on, so it can animate out.
function RunInspectorContent(props: ComponentProps<typeof RunInspectorPanel>) {
  const { open } = use(RunInspectorContext);
  const [opened, setOpened] = useState(open);
  if (open && !opened) {
    setOpened(true);
  }
  return opened || open ? <RunInspectorPanel {...props} /> : null;
}

/** The summary and the timeline (rendered inside the open panel). */
const RunInspectorSteps = dynamic(() =>
  import("./run-inspector-panel").then((m) => m.RunInspectorSteps),
);

function RunInspectorError({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      data-slot="run-inspector-error"
      className={cn(
        "rounded-xl bg-danger-soft px-3 py-2 font-mono text-xs wrap-anywhere text-danger-soft-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  type RunData,
  RunInspector,
  RunInspectorContent,
  RunInspectorError,
  RunInspectorSteps,
  RunInspectorTrigger,
  type RunModelStep,
  type RunStep,
  type RunStepStatus,
  type RunToolStep,
};
