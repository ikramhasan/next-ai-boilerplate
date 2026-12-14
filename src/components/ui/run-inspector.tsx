"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import {
  BrainIcon,
  CircleCheckIcon,
  CircleXIcon,
  ListTreeIcon,
  RotateCcwIcon,
  SparklesIcon,
  UnplugIcon,
  WrenchIcon,
} from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useState,
} from "react";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "@/components/ui/code-block";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  formatCost,
  formatDuration,
  formatTokenCount,
} from "@/components/ui/message-usage";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useHighlightedCode } from "@/hooks/use-highlighted-code";
import { useIsMobile } from "@/hooks/use-mobile";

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

const RunInspectorContext = createContext<RunInspectorContextValue>({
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
  "aria-label": ariaLabel = "Run details",
  ...props
}: ComponentProps<typeof ChatMessageAction>) {
  const { open, setOpen } = use(RunInspectorContext);
  return (
    <ChatMessageAction
      data-slot="run-inspector-trigger"
      aria-label={ariaLabel}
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

// The panel: a side sheet from `md`, a bottom drawer below.
function RunInspectorContent({
  title = "Run details",
  description,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const { open, setOpen } = use(RunInspectorContext);
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
        <DrawerContent
          data-slot="run-inspector"
          className={cn("[--drawer-height:85dvh]", className)}
        >
          <DrawerHeader>
            <DrawerTitle className="text-base font-medium">{title}</DrawerTitle>
            {description ? (
              <DrawerDescription>{description}</DrawerDescription>
            ) : null}
          </DrawerHeader>
          <DrawerBody className="flex flex-col gap-5 pb-6 select-text">
            {children}
          </DrawerBody>
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        data-slot="run-inspector"
        side="right"
        className={cn("w-lg gap-4 px-0 pb-0", className)}
      >
        <SheetHeader className="px-6 pe-14">
          <SheetTitle>{title}</SheetTitle>
          {description ? (
            <SheetDescription>{description}</SheetDescription>
          ) : null}
        </SheetHeader>
        <SheetBody className="mx-0 flex flex-col gap-5 px-6 pb-6 text-foreground">
          {children}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

// ------------------------------------------------------------- summary ----

const RunContext = createContext<{ durationMs?: number }>({});

function RunInspectorStat({
  label,
  value,
  muted = false,
}: {
  label: ReactNode;
  value: ReactNode;
  muted?: boolean;
}) {
  return (
    <div
      data-slot="run-inspector-stat"
      className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-fill px-3 py-2.5"
    >
      <dt className="truncate text-[11px] font-medium text-muted-foreground">
        {label}
      </dt>
      <dd
        className={cn(
          "truncate text-[15px] leading-5 font-medium text-foreground tabular-nums",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function RunInspectorSummary({
  run,
  className,
  ...props
}: ComponentProps<"section"> & { run: RunData }) {
  const fellBack =
    run.requestedModel !== undefined &&
    run.model !== undefined &&
    run.requestedModel !== run.model;
  const cost = formatCost(run.cost, run.currency);
  const modelCalls = run.steps.filter((step) => step.type === "model").length;
  const toolCalls = run.steps.length - modelCalls;
  const errors = run.steps.filter((step) => step.status === "error").length;

  return (
    <section
      data-slot="run-inspector-summary"
      aria-label="Totals"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      {run.model ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[11px] font-medium text-muted-foreground">
            {fellBack ? "Answered by" : "Model"}
          </span>
          <span className="text-sm font-medium wrap-anywhere">{run.model}</span>
          {fellBack ? (
            <span className="text-xs wrap-anywhere text-muted-foreground">
              Requested {run.requestedModel}
            </span>
          ) : null}
        </div>
      ) : null}
      <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <RunInspectorStat
          label="Duration"
          value={
            run.durationMs === undefined ? "—" : formatDuration(run.durationMs)
          }
          muted={run.durationMs === undefined}
        />
        <RunInspectorStat
          label="Tokens"
          value={
            run.totalTokens === undefined
              ? "—"
              : formatTokenCount(run.totalTokens)
          }
          muted={run.totalTokens === undefined}
        />
        <RunInspectorStat
          label="Cost"
          value={cost ?? "Unknown"}
          muted={cost === undefined}
        />
        <RunInspectorStat
          label="Steps"
          value={
            <span
              title={`${modelCalls} model ${modelCalls === 1 ? "call" : "calls"}, ${toolCalls} tool ${toolCalls === 1 ? "call" : "calls"}${errors ? `, ${errors} failed` : ""}`}
            >
              {run.steps.length}
              {errors ? (
                <span className="ms-1.5 text-xs font-normal text-danger">
                  {errors} failed
                </span>
              ) : null}
            </span>
          }
        />
      </dl>
      {run.interruptedCalls ? (
        <p
          data-slot="run-inspector-interrupted"
          className="text-xs text-muted-foreground text-pretty"
        >
          {run.interruptedCalls === 1
            ? "1 interrupted call with unknown usage. Its input is counted when it was known; its output is not, so the real cost is a little higher."
            : `${run.interruptedCalls} interrupted calls with unknown usage. Their input is counted when it was known; their output is not, so the real cost is a little higher.`}
        </p>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------ timeline ----

function RunInspectorTimeline({
  durationMs,
  className,
  children,
  ...props
}: ComponentProps<"ol"> & {
  /** Length of the run, for the waterfall bars. */
  durationMs?: number;
}) {
  return (
    <RunContext value={{ durationMs }}>
      <section
        data-slot="run-inspector-timeline"
        aria-label="Steps"
        className="flex flex-col gap-2"
      >
        <h3 className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Timeline
        </h3>
        <ol className={cn("flex min-w-0 flex-col", className)} {...props}>
          {children}
        </ol>
      </section>
    </RunContext>
  );
}

const stepIcons = {
  model: SparklesIcon,
  tool: WrenchIcon,
} as const;

function StepMark({ step }: { step: RunStep }) {
  const Icon =
    step.status === "error"
      ? CircleXIcon
      : step.status === "retried"
        ? RotateCcwIcon
        : step.status === "interrupted"
          ? UnplugIcon
          : step.type === "model" && step.reasoningTokens
            ? BrainIcon
            : stepIcons[step.type];
  return (
    <span
      data-slot="run-inspector-step-mark"
      aria-hidden="true"
      className={cn(
        "relative z-10 flex size-4.5 shrink-0 items-center justify-center rounded-full bg-foreground/7 text-muted-foreground [&>svg]:size-3",
        "group-data-[status=error]/run-step:bg-danger-soft group-data-[status=error]/run-step:text-danger-soft-foreground",
        "group-data-[status=running]/run-step:bg-primary-soft group-data-[status=running]/run-step:text-primary-soft-foreground",
        "group-data-[status=retried]/run-step:border group-data-[status=retried]/run-step:border-dashed group-data-[status=retried]/run-step:border-muted-foreground/60 group-data-[status=retried]/run-step:bg-transparent",
        "group-data-[status=interrupted]/run-step:bg-warning-soft group-data-[status=interrupted]/run-step:text-warning-soft-foreground",
      )}
    >
      {step.status === "running" ? <Spinner className="size-3" /> : <Icon />}
    </span>
  );
}

// Waterfall bar color: model calls in primary, tools muted, failures danger.
const barTone: Record<
  "model" | "tool" | Exclude<RunStepStatus, "success">,
  string
> = {
  model: "bg-primary/50",
  tool: "bg-muted-foreground/45",
  running: "bg-primary/60",
  error: "bg-danger/60",
  retried: "bg-muted-foreground/30",
  interrupted: "bg-warning/60",
};

function stepTitle(step: RunStep) {
  return step.type === "model" ? step.model : step.name;
}

function stepFacts(step: RunStep) {
  const facts: string[] = [];
  if (step.attempt && (step.attempt > 1 || step.status === "retried")) {
    facts.push(`Attempt ${step.attempt}`);
  }
  if (step.type === "model") {
    if (step.status === "retried") facts.push("Failed, retried");
    if (step.status === "interrupted") {
      // Short: the facts line truncates on phones. The summary explains.
      facts.push("Interrupted");
    }
    // An interrupted call cut off before its response started measured
    // nothing: no token line.
    const measured = step.status !== "interrupted" || step.usage === "partial";
    if (
      measured &&
      (step.inputTokens !== undefined || step.outputTokens !== undefined)
    ) {
      const input =
        (step.inputTokens ?? 0) +
        (step.cacheReadTokens ?? 0) +
        (step.cacheWriteTokens ?? 0);
      facts.push(
        step.status === "interrupted"
          ? `${formatTokenCount(input)} in`
          : `${formatTokenCount(input)} in · ${formatTokenCount(step.outputTokens ?? 0)} out`,
      );
    }
    const cost = formatCost(step.cost);
    if (cost) facts.push(cost);
    if (step.finishReason) facts.push(step.finishReason);
  } else {
    facts.push(
      step.status === "running"
        ? "Running"
        : step.status === "error"
          ? "Failed"
          : step.status === "retried"
            ? "Failed, retried"
            : "Succeeded",
    );
  }
  return facts.join(" · ");
}

// One step: a row button with the mark, title, duration and facts. Pass the
// panel content as children (RunInspectorModelDetails / RunInspectorToolDetails);
// without children the default details for the step render.
function RunInspectorStep({
  step,
  className,
  children,
  ...props
}: Omit<CollapsiblePrimitive.Root.Props, "children"> & {
  step: RunStep;
  children?: ReactNode;
}) {
  const { durationMs: runDuration } = use(RunContext);
  const showBar =
    runDuration !== undefined &&
    runDuration > 0 &&
    step.offsetMs !== undefined &&
    step.durationMs !== undefined;
  const barStart = showBar
    ? Math.min(Math.max((step.offsetMs ?? 0) / runDuration, 0), 1)
    : 0;
  const barWidth = showBar
    ? Math.min(
        Math.max((step.durationMs ?? 0) / runDuration, 0.01),
        1 - barStart,
      )
    : 0;

  return (
    <li
      data-slot="run-inspector-step"
      data-type={step.type}
      data-status={step.status}
      className={cn(
        "group/run-step relative pb-1 last:pb-0",
        // The rail: from under this mark to the next one.
        "before:absolute before:start-[18.5px] before:top-7 before:-bottom-2 before:border-s before:border-muted-foreground/26 last:before:hidden data-[status=running]:before:border-dashed data-[status=running]:before:border-muted-foreground/45",
        className,
      )}
    >
      <Collapsible {...props}>
        <CollapsibleTrigger
          data-slot="run-inspector-step-trigger"
          className="group/run-step-trigger flex w-full min-w-0 cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2 text-start [transition:background-color_150ms_var(--ease-out-quint)] hover:bg-default/60 focus-visible:focus-ring aria-expanded:bg-default/40 motion-reduce:transition-none"
        >
          <span className="flex h-5 items-center">
            <StepMark step={step} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex min-w-0 items-center gap-2">
              <span
                data-slot="run-inspector-step-title"
                className={cn(
                  "min-w-0 truncate text-sm leading-5 text-foreground/86",
                  step.type === "tool" && "font-mono text-[13px]",
                  step.status === "running" &&
                    "font-medium text-foreground heroui-shimmer",
                  step.status === "retried" && "text-muted-foreground",
                )}
              >
                {stepTitle(step)}
              </span>
              <span className="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {step.durationMs === undefined
                  ? step.status === "running"
                    ? ""
                    : "—"
                  : formatDuration(step.durationMs)}
              </span>
              <CollapsibleIndicator className="ms-0 size-3.5 text-muted-foreground" />
            </span>
            <span
              data-slot="run-inspector-step-facts"
              className={cn(
                "truncate text-xs text-muted-foreground tabular-nums",
                step.status === "error" && "text-danger",
              )}
            >
              {step.status === "error" && step.error
                ? step.error
                : stepFacts(step)}
            </span>
            {showBar ? (
              <span
                aria-hidden="true"
                className="relative mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-foreground/6"
              >
                <span
                  className={cn(
                    "absolute inset-y-0 rounded-full",
                    barTone[
                      step.status === "success" ? step.type : step.status
                    ],
                  )}
                  style={{
                    insetInlineStart: `${barStart * 100}%`,
                    width: `${barWidth * 100}%`,
                  }}
                />
              </span>
            ) : null}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent data-slot="run-inspector-step-content">
          <div className="flex min-w-0 flex-col gap-3 ps-10.5 pe-2.5 pt-1 pb-3">
            {children ??
              (step.type === "model" ? (
                <RunInspectorModelDetails step={step} />
              ) : (
                <RunInspectorToolDetails step={step} />
              ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}

function DetailRow({
  label,
  value,
  inset,
  muted,
}: {
  label: ReactNode;
  value: ReactNode;
  inset?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="contents">
      <dt className={cn("text-muted-foreground", inset && "ps-3")}>{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-end wrap-anywhere text-foreground tabular-nums",
          muted && "text-muted-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function tokenDetail(label: string, value: number | undefined, inset = false) {
  if (value === undefined) return null;
  return (
    <DetailRow
      key={label}
      label={label}
      value={formatTokenCount(value)}
      inset={inset}
      muted={value === 0}
    />
  );
}

const detailListClassName =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-xl bg-fill px-3 py-2.5 text-xs";

function RunInspectorModelDetails({ step }: { step: RunModelStep }) {
  const cost = formatCost(step.cost);
  return (
    <>
      {step.error ? <RunInspectorError>{step.error}</RunInspectorError> : null}
      <dl className={detailListClassName} aria-label="Tokens">
        {tokenDetail("Input", step.inputTokens)}
        {tokenDetail("Cache read", step.cacheReadTokens)}
        {tokenDetail("Cache write", step.cacheWriteTokens)}
        {tokenDetail("Output", step.outputTokens)}
        {tokenDetail("Reasoning", step.reasoningTokens, true)}
        {step.cost !== undefined ? (
          <DetailRow
            label="Cost"
            value={cost ?? "Price unavailable"}
            muted={cost === undefined}
          />
        ) : null}
      </dl>
      <dl className={detailListClassName} aria-label="Latency">
        {step.durationMs !== undefined ? (
          <DetailRow label="Duration" value={formatDuration(step.durationMs)} />
        ) : null}
        {step.timeToFirstTokenMs !== undefined ? (
          <DetailRow
            label="Time to first token"
            value={formatDuration(step.timeToFirstTokenMs)}
          />
        ) : null}
        {step.finishReason ? (
          <DetailRow
            label="Finish reason"
            value={<span className="font-mono">{step.finishReason}</span>}
          />
        ) : null}
        {step.requestId ? (
          <DetailRow
            label="Request"
            value={
              <span className="font-mono select-all">{step.requestId}</span>
            }
          />
        ) : null}
      </dl>
    </>
  );
}

function RunInspectorToolDetails({ step }: { step: RunToolStep }) {
  return (
    <>
      {step.input !== undefined ? (
        <RunInspectorPayload label="Input" value={step.input} />
      ) : null}
      {step.error ? <RunInspectorError>{step.error}</RunInspectorError> : null}
      {step.output !== undefined ? (
        <RunInspectorPayload label="Output" value={step.output} />
      ) : null}
      {step.input === undefined && step.output === undefined && !step.error ? (
        <p className="text-xs text-muted-foreground">
          {step.status === "running" ? "Waiting for output…" : "No payload."}
        </p>
      ) : null}
    </>
  );
}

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

// ------------------------------------------------------------- payload ----

const HIGHLIGHT_LIMIT = 24_000;
const INITIAL_LINES = 120;
const MORE_LINES = 500;
/** Lines longer than this are cut (a minified blob is one huge line). */
const LINE_LIMIT = 2_000;

function stringify(value: unknown) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

function sizeLabel(length: number) {
  if (length < 1000) return `${length} chars`;
  if (length < 1_000_000)
    return `${(length / 1000).toFixed(length < 10_000 ? 1 : 0)} KB`;
  return `${(length / 1_000_000).toFixed(1)} MB`;
}

// A tool input or output: highlighted JSON when small, plain text when big,
// cut to the first lines with "Show more" / "Show all".
function RunInspectorPayload({
  label,
  value,
  language = "json",
  className,
}: {
  label: ReactNode;
  /** An object (pretty-printed as JSON) or text. */
  value: unknown;
  language?: string;
  className?: string;
}) {
  const text = stringify(value);
  const small = text.length <= HIGHLIGHT_LIMIT;
  const highlighted = useHighlightedCode(
    small ? text : "",
    typeof value === "string" ? "text" : language,
  );
  const [limit, setLimit] = useState(INITIAL_LINES);

  const lines: ReactNode[] = small
    ? highlighted
    : text
        .split("\n", limit + 1)
        .map((line) =>
          line.length > LINE_LIMIT ? `${line.slice(0, LINE_LIMIT)} …` : line,
        );
  const totalLines = small ? lines.length : countLines(text);
  const shown = lines.slice(0, limit);
  const hiddenLines = Math.max(totalLines - shown.length, 0);

  return (
    <div data-slot="run-inspector-payload" className={cn("min-w-0", className)}>
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle className="font-medium tracking-wide uppercase">
            {label}
          </CodeBlockTitle>
          <span className="ms-auto text-[11px] text-muted-foreground tabular-nums">
            {sizeLabel(text.length)}
          </span>
          <CodeBlockActions className="ms-0">
            <CodeBlockCopyButton value={text} />
          </CodeBlockActions>
        </CodeBlockHeader>
        <CodeBlockContent className="max-h-80 overscroll-contain">
          {shown.map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: code lines are positional and never reorder
            <CodeBlockLine key={index}>{line}</CodeBlockLine>
          ))}
        </CodeBlockContent>
        {hiddenLines > 0 ? (
          <CodeBlockFooter className="justify-between pt-1">
            <span className="tabular-nums">
              {formatTokenCount(hiddenLines)} more{" "}
              {hiddenLines === 1 ? "line" : "lines"}
            </span>
            <span className="flex gap-1">
              <PayloadButton onClick={() => setLimit(limit + MORE_LINES)}>
                Show more
              </PayloadButton>
              {hiddenLines > MORE_LINES ? (
                <PayloadButton onClick={() => setLimit(totalLines)}>
                  Show all
                </PayloadButton>
              ) : null}
            </span>
          </CodeBlockFooter>
        ) : null}
      </CodeBlock>
    </div>
  );
}

function countLines(text: string) {
  let count = 1;
  for (
    let index = text.indexOf("\n");
    index !== -1;
    index = text.indexOf("\n", index + 1)
  ) {
    count++;
  }
  return count;
}

function PayloadButton(props: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className="relative inline-flex h-6 cursor-pointer items-center rounded-lg px-2 text-xs font-medium text-foreground no-highlight outline-none [transition:background-color_150ms_var(--ease-out-quint)] after:absolute after:-inset-y-1 hover:bg-default focus-visible:focus-ring motion-reduce:transition-none"
      {...props}
    />
  );
}

// The summary and the whole timeline for a run.
function RunInspectorSteps({ run }: { run: RunData }) {
  return (
    <>
      <RunInspectorSummary run={run} />
      <RunInspectorTimeline durationMs={run.durationMs}>
        {run.steps.map((step) => (
          <RunInspectorStep key={step.id} step={step} />
        ))}
      </RunInspectorTimeline>
    </>
  );
}

export {
  type RunData,
  RunInspector,
  RunInspectorContent,
  RunInspectorError,
  RunInspectorModelDetails,
  RunInspectorPayload,
  RunInspectorStat,
  RunInspectorStep,
  RunInspectorSteps,
  RunInspectorSummary,
  RunInspectorTimeline,
  RunInspectorToolDetails,
  RunInspectorTrigger,
  type RunModelStep,
  type RunStep,
  type RunStepStatus,
  type RunToolStep,
};
