"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Children,
  createContext,
  isValidElement,
  type ReactNode,
  use,
  useEffect,
  useRef,
  useState,
} from "react";
import { CollapsibleContent } from "@/components/ui/collapsible";
import { Loader } from "@/components/ui/loader";

// HeroUI Pro AgentProgress: an agent's plan with the progress of each task.
// - Card (default): a 16px-radius surface with `shadow-surface`. Plain: no
//   surface and no inline padding, for a list inside a chat message.
// - Header: a button (in an h3) with 14px vertical and 16px inline padding,
//   filled with `default` at 60% on hover. The title is 14px medium (two
//   lines, then truncated); the summary line below is 12px `muted` with a
//   medium status word ("Needs input · 4 of 6 · 3m 03s"). A running plan's
//   word is read but not shown. A 16px chevron turns -180deg in 200ms.
// - Tasks: a 16px mark lane and the text, 12px apart. Marks are 20px: a
//   dotted ring (pending), a `primary-soft` disc with a ring Loader (active)
//   or a pause icon (requires-action), a `danger` 15% disc with a cross
//   (error), an 18px 7% disc with a check (complete) or minus (skipped), and a
//   `muted` square (interrupted). 1px lines join the marks, dashed after an
//   unfinished task. Task titles are 14px at 86% foreground; active ones are
//   medium foreground and pending ones `muted` at 80%.
// - `size="sm"`: 13px title, 12px tasks, 16px marks, 8px gaps.
// - Motion (`agent-progress*` utilities in globals.css): marks crossfade and
//   scale from 0.92 over 200ms (out-quint), a check draws its stroke in 250ms,
//   the panel height follows HeroUI's 350ms spring, and tasks, actions, and
//   status words that arrive after the first render fade in (tasks rise 4px).
//   A complete plan collapses to its header and footer unless focus is in it.

type AgentProgressStatus =
  | "planning"
  | "running"
  | "awaiting-input"
  | "complete"
  | "stopped"
  | "error";

type AgentProgressTaskStatus =
  | "pending"
  | "active"
  | "complete"
  | "error"
  | "skipped"
  | "requires-action";

/** A task's status as drawn: an active task of a stopped run is interrupted. */
type AgentProgressTaskDisplayStatus = AgentProgressTaskStatus | "interrupted";

type Glyph =
  | "pending"
  | "active"
  | "requires-action"
  | "complete"
  | "error"
  | "skipped"
  | "interrupted";

// Message keys under `ui.agentProgress.run` and `ui.agentProgress.task`.
const RUN_LABELS = {
  planning: "planning",
  running: "running",
  "awaiting-input": "awaitingInput",
  complete: "complete",
  stopped: "stopped",
  error: "error",
} as const satisfies Record<AgentProgressStatus, string>;

const TASK_LABELS = {
  pending: "pending",
  active: "active",
  complete: "complete",
  error: "error",
  skipped: "skipped",
  "requires-action": "requiresAction",
  interrupted: "interrupted",
} as const satisfies Record<AgentProgressTaskDisplayStatus, string>;

const RUN_GLYPHS: Record<AgentProgressStatus, Glyph | null> = {
  planning: null,
  running: "active",
  "awaiting-input": "requires-action",
  complete: "complete",
  stopped: "interrupted",
  error: "error",
};

interface AgentProgressContextValue {
  status: AgentProgressStatus;
  open: boolean;
  announce: (message: string) => void;
}

const AgentProgressContext = createContext<AgentProgressContextValue>({
  status: "running",
  open: true,
  announce: () => {},
});

function AgentProgress({
  status = "running",
  collapseOnComplete = true,
  variant = "card",
  size = "md",
  defaultOpen,
  open: openProp,
  onOpenChange,
  className,
  children,
  ...props
}: Omit<
  CollapsiblePrimitive.Root.Props,
  "children" | "className" | "open" | "defaultOpen" | "onOpenChange"
> & {
  className?: string;
  /** Status of the whole run. */
  status?: AgentProgressStatus;
  /** Collapse the plan when the run turns complete, and start a complete plan closed. */
  collapseOnComplete?: boolean;
  /** Surface of the root. */
  variant?: "card" | "plain";
  /** Density of the plan. `sm` fits a narrow chat column. */
  size?: "sm" | "md";
  /** Initial open state when uncontrolled. Open unless the plan starts complete. */
  defaultOpen?: boolean;
  /** Controlled open state. */
  open?: boolean;
  /** Called when the open state changes, including the collapse on complete. */
  onOpenChange?: (open: boolean) => void;
  /** The header, content, and footer, or a function of the open state. */
  children?: ReactNode | ((state: { open: boolean }) => ReactNode);
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(
    () => defaultOpen ?? !(collapseOnComplete && status === "complete"),
  );
  const open = openProp ?? uncontrolledOpen;
  const [mounted, setMounted] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const previousStatus = useRef(status);
  const pending = useRef<string[]>([]);

  const setOpen = (next: boolean) => {
    if (openProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  // Several tasks can change in one render: announce them together.
  const announce = (message: string) => {
    pending.current.push(message);
    if (pending.current.length > 1) return;
    setTimeout(() => {
      setAnnouncement(pending.current.join(". "));
      pending.current = [];
    }, 0);
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (previousStatus.current === status) return;
    previousStatus.current = status;
    if (status !== "complete" || !collapseOnComplete || !open) return;
    // Never hide focus: a plan with focus among its tasks stays open.
    const content = rootRef.current?.querySelector(
      "[data-slot=agent-progress-content]",
    );
    if (content?.contains(document.activeElement)) return;
    if (openProp === undefined) setUncontrolledOpen(false);
    onOpenChange?.(false);
  });

  return (
    <AgentProgressContext value={{ status, open, announce }}>
      <CollapsiblePrimitive.Root
        ref={rootRef}
        data-slot="agent-progress"
        data-status={status}
        data-variant={variant}
        data-size={size}
        data-expanded={open || undefined}
        data-mounted={mounted || undefined}
        open={open}
        onOpenChange={setOpen}
        className={cn(
          "group/agent-progress relative flex w-full flex-col text-sm agent-progress",
          variant === "card" &&
            "overflow-clip rounded-2xl border border-transparent bg-surface text-surface-foreground shadow-surface",
          className,
        )}
        {...props}
      >
        <span
          data-slot="agent-progress-announcer"
          role="status"
          className="sr-only"
        >
          {announcement}
        </span>
        {typeof children === "function" ? children({ open }) : children}
      </CollapsiblePrimitive.Root>
    </AgentProgressContext>
  );
}

// Lays out AgentProgressHeader and AgentProgressHeaderAction in one row.
function AgentProgressHeaderRow({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-header-row"
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)_auto_auto] *:data-[slot=agent-progress-heading]:col-span-full *:data-[slot=agent-progress-heading]:row-start-1 *:data-[slot=agent-progress-heading]:grid *:data-[slot=agent-progress-heading]:grid-cols-subgrid",
        className,
      )}
      {...props}
    />
  );
}

// The header button inside a heading. Put the title, status mark, summary,
// and indicator inside it.
function AgentProgressHeader({
  headingLevel = 3,
  className,
  ...props
}: Omit<CollapsiblePrimitive.Trigger.Props, "className"> & {
  className?: string;
  /** Level of the heading around the header. */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
}) {
  const Heading = `h${headingLevel}` as "h3";
  return (
    <Heading data-slot="agent-progress-heading" className="flex min-w-0">
      <CollapsiblePrimitive.Trigger
        data-slot="agent-progress-header"
        className={cn(
          "group/agent-progress-header relative grid w-full min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center px-(--agent-progress-inset) py-3.5 text-start no-highlight outline-none [transition:background-color_var(--agent-progress-duration)_var(--agent-progress-ease)] hover:bg-default/60 active:bg-default/60 motion-reduce:transition-none",
          "in-data-[slot=agent-progress-header-row]:col-span-full in-data-[slot=agent-progress-header-row]:grid-cols-subgrid",
          // Card: the fill follows the top corners and the focus ring sits inside.
          "group-data-[variant=card]/agent-progress:rounded-t-[calc(var(--radius-2xl)-1px)] group-data-[variant=card]/agent-progress:after:pointer-events-none group-data-[variant=card]/agent-progress:after:absolute group-data-[variant=card]/agent-progress:after:inset-0 group-data-[variant=card]/agent-progress:after:rounded-[calc(var(--radius-2xl)-1px)] group-data-[variant=card]/agent-progress:focus-visible:after:ring-2 group-data-[variant=card]/agent-progress:focus-visible:after:ring-focus group-data-[variant=card]/agent-progress:focus-visible:after:ring-inset",
          // Plain: the fill bleeds 8px past the text.
          "group-data-[variant=plain]/agent-progress:-mx-2 group-data-[variant=plain]/agent-progress:w-[calc(100%+--spacing(4))] group-data-[variant=plain]/agent-progress:rounded-[calc(var(--radius)*1.25)] group-data-[variant=plain]/agent-progress:px-2 group-data-[variant=plain]/agent-progress:focus-visible:focus-ring group-data-[variant=plain]/agent-progress:group-data-[size=sm]/agent-progress:-my-2 group-data-[variant=plain]/agent-progress:group-data-[size=sm]/agent-progress:py-2",
          className,
        )}
        {...props}
      />
    </Heading>
  );
}

// An action beside the header button, between the summary and the chevron.
// Place it after AgentProgressHeader; pressing it never toggles the plan.
function AgentProgressHeaderAction({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-header-action"
      className={cn(
        "relative col-start-3 row-start-1 ms-(--agent-progress-header-gap) flex items-center gap-2 self-center agent-progress-fade-in",
        className,
      )}
      {...props}
    />
  );
}

// The plan name. Wraps to two lines, then truncates.
function AgentProgressTitle({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="agent-progress-title"
      className={cn(
        "col-span-2 col-start-1 line-clamp-2 text-sm font-medium wrap-break-word text-foreground group-data-[size=sm]/agent-progress:text-[13px] group-data-[size=sm]/agent-progress:leading-4.5",
        className,
      )}
      {...props}
    />
  );
}

// The run's status as a task mark, at the start of the summary line. Hidden
// while planning. Pass an icon to replace the mark.
function AgentProgressStatusMark({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const { status } = use(AgentProgressContext);
  const glyph = RUN_GLYPHS[status];
  if (!glyph) return null;
  return (
    <span
      data-slot="agent-progress-status-mark"
      data-status={status}
      aria-hidden="true"
      className={cn(
        "col-start-1 row-start-2 me-1.5 mt-0.5 grid size-(--agent-progress-mark-size) shrink-0 place-items-center [--agent-progress-active-inset:calc(var(--spacing)*0.75)] [--agent-progress-glyph-disc:var(--agent-progress-mark-size)] [--agent-progress-glyph-icon:calc(var(--spacing)*2.5)] [--agent-progress-glyph-square:calc(var(--spacing)*2)] [--agent-progress-mark-size:calc(var(--spacing)*4)] agent-progress-fade-in",
        className,
      )}
      {...props}
    >
      {children ? (
        <span
          data-slot="agent-progress-status-icon"
          data-status={status}
          className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground data-[status=awaiting-input]:text-primary data-[status=error]:text-danger data-[status=running]:text-primary [&_svg]:size-3.5"
        >
          {children}
        </span>
      ) : (
        <MarkGlyphs glyph={glyph} />
      )}
    </span>
  );
}

// Leads with the run's status word, then its children (a count and the
// elapsed time). Stays on one line; the children truncate first.
function AgentProgressSummary({
  statusLabel,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  /** Replaces the status word. `null` hides it. */
  statusLabel?: ReactNode;
}) {
  const { status } = use(AgentProgressContext);
  const t = useTranslations("ui.agentProgress.run");
  const word = statusLabel === undefined ? t(RUN_LABELS[status]) : statusLabel;
  // A running plan's default word is read but not shown.
  const hidden = statusLabel === undefined && status === "running";
  const hasDetail = children !== undefined && children !== null;
  return (
    <span
      data-slot="agent-progress-summary"
      data-status={status}
      className={cn(
        "col-start-2 mt-0.5 flex min-w-0 items-baseline text-xs whitespace-nowrap text-muted-foreground tabular-nums group-data-[size=sm]/agent-progress:text-[11px] group-data-[size=sm]/agent-progress:leading-4",
        className,
      )}
      {...props}
    >
      {word === null ? null : (
        <span
          key={typeof word === "string" ? word : undefined}
          data-slot="agent-progress-summary-status"
          data-hidden={hidden || undefined}
          className={cn(
            "shrink-0 font-medium text-foreground agent-progress-fade-in",
            hasDetail &&
              "after:mx-1 after:font-normal after:text-muted-foreground after:content-['·'_/_'']",
            hidden && "sr-only",
          )}
        >
          {word}
        </span>
      )}
      {hasDetail ? (
        <span
          key={typeof children === "string" ? children : undefined}
          data-slot="agent-progress-summary-detail"
          className="min-w-0 truncate agent-progress-fade-in"
        >
          {children}
        </span>
      ) : null}
    </span>
  );
}

// The chevron. Pass an icon to replace it.
function AgentProgressIndicator({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const { open } = use(AgentProgressContext);
  return (
    <span
      data-slot="agent-progress-indicator"
      data-expanded={open || undefined}
      aria-hidden="true"
      className={cn(
        "col-start-[-2] row-span-2 row-start-1 ms-(--agent-progress-header-gap) flex size-4 items-center justify-center text-muted-foreground [transition:rotate_var(--agent-progress-indicator-duration)_cubic-bezier(0.4,0,0.2,1)] group-data-[size=sm]/agent-progress:size-3.5 data-expanded:-rotate-180 motion-reduce:transition-none [&_svg]:size-full",
        className,
      )}
      {...props}
    >
      {children ?? <ChevronDownIcon />}
    </span>
  );
}

// The collapsible panel around the task list. It stays mounted (hidden until
// found) while closed, so task changes are still announced and found by
// find-in-page.
function AgentProgressContent({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof CollapsibleContent>, "className"> & {
  className?: string;
}) {
  return (
    <CollapsibleContent
      data-slot="agent-progress-content"
      hiddenUntilFound
      className="[transition:height_var(--agent-progress-spring-duration)_var(--agent-progress-spring),opacity_var(--agent-progress-duration)_var(--agent-progress-ease)]"
      {...props}
    >
      <div
        data-slot="agent-progress-body"
        className={cn(
          "border-t border-separator px-(--agent-progress-inset) py-2",
          className,
        )}
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

interface AgentProgressListContextValue {
  statusLabel?: (state: {
    status: AgentProgressTaskDisplayStatus;
    defaultLabel: string;
  }) => ReactNode;
}

const AgentProgressListContext = createContext<AgentProgressListContextValue>(
  {},
);
const AgentProgressCurrentContext = createContext(false);

// The ordered task list. The earliest active or requires-action task is the
// current step.
function AgentProgressList({
  statusLabel,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"ol">, "children"> &
  AgentProgressListContextValue & { children?: ReactNode }) {
  const items = Children.toArray(children);
  const current = items.findIndex(
    (child) =>
      isValidElement<{ status?: AgentProgressTaskStatus }>(child) &&
      child.type === AgentProgressTask &&
      (child.props.status === "active" ||
        child.props.status === "requires-action"),
  );
  return (
    <AgentProgressListContext value={{ statusLabel }}>
      <ol
        data-slot="agent-progress-list"
        className={cn("m-0 flex list-none flex-col p-0", className)}
        {...props}
      >
        {items.map((child, index) => (
          <AgentProgressCurrentContext
            key={isValidElement(child) ? child.key : index}
            value={index === current}
          >
            {child}
          </AgentProgressCurrentContext>
        ))}
      </ol>
    </AgentProgressListContext>
  );
}

interface AgentProgressTaskContextValue {
  status: AgentProgressTaskDisplayStatus;
  activeLabel?: ReactNode;
  elapsed?: ReactNode;
}

const AgentProgressTaskContext = createContext<AgentProgressTaskContextValue>({
  status: "pending",
});

function AgentProgressTask({
  status = "pending",
  activeLabel,
  elapsed,
  className,
  children,
  ...props
}: React.ComponentProps<"li"> & {
  /** Progress of the task. */
  status?: AgentProgressTaskStatus;
  /** Shown instead of the title while the task is active ("Running the tests"). */
  activeLabel?: ReactNode;
  /** Elapsed time, shown in the task meta. */
  elapsed?: ReactNode;
}) {
  const run = use(AgentProgressContext);
  const list = use(AgentProgressListContext);
  const current = use(AgentProgressCurrentContext);
  const displayStatus: AgentProgressTaskDisplayStatus =
    status === "active" && (run.status === "stopped" || run.status === "error")
      ? "interrupted"
      : status;
  const t = useTranslations("ui.agentProgress");
  const defaultLabel = t(`task.${TASK_LABELS[displayStatus]}`);
  const label =
    list.statusLabel?.({ status: displayStatus, defaultLabel }) || defaultLabel;

  // Announce each status change once; the first render stays silent.
  const ref = useRef<HTMLLIElement>(null);
  const previous = useRef(displayStatus);
  useEffect(() => {
    if (previous.current === displayStatus) return;
    previous.current = displayStatus;
    const title = ref.current?.querySelector(
      "[data-slot=agent-progress-task-title]",
    )?.textContent;
    run.announce(
      title ? t("announcement", { title, status: defaultLabel }) : defaultLabel,
    );
  });

  const items = Children.toArray(children);
  const indicator = items.find(
    (child) =>
      isValidElement(child) && child.type === AgentProgressTaskIndicator,
  );
  const body = items.filter((child) => child !== indicator);

  return (
    <AgentProgressTaskContext
      value={{ status: displayStatus, activeLabel, elapsed }}
    >
      <li
        ref={ref}
        data-slot="agent-progress-task"
        data-status={displayStatus}
        aria-current={
          current && displayStatus !== "interrupted" ? "step" : undefined
        }
        className={cn(
          "group/agent-progress-task flex gap-3 [--agent-progress-unfold-delay:0s] group-data-[size=sm]/agent-progress:gap-2 data-[status=requires-action]:[--agent-progress-unfold-delay:var(--agent-progress-duration)] agent-progress-rise-in",
          className,
        )}
        {...props}
      >
        {indicator ?? <AgentProgressTaskIndicator />}
        <div
          data-slot="agent-progress-task-body"
          className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 py-1.5 *:col-start-1"
        >
          <span data-slot="agent-progress-task-status" className="sr-only">
            {label}
          </span>
          {body}
          {elapsed !== undefined ? (
            <AgentProgressTaskMeta>{elapsed}</AgentProgressTaskMeta>
          ) : null}
        </div>
      </li>
    </AgentProgressTaskContext>
  );
}

// The status mark and the lines to the tasks around it. A task renders one
// when you omit it; pass an icon (or a function of the status) to replace the
// mark.
function AgentProgressTaskIndicator({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  children?:
    | ReactNode
    | ((state: { status: AgentProgressTaskDisplayStatus }) => ReactNode);
}) {
  const { status } = use(AgentProgressTaskContext);
  const icon = typeof children === "function" ? children({ status }) : children;
  return (
    <span
      data-slot="agent-progress-task-indicator"
      data-status={status}
      aria-hidden="true"
      className={cn(
        "flex w-4 shrink-0 flex-col items-center gap-1 agent-progress-task-indicator data-[status=requires-action]:[--agent-progress-status-duration:var(--agent-progress-duration)]",
        className,
      )}
      {...props}
    >
      <span
        data-slot="agent-progress-task-mark"
        className={cn(
          "my-[calc((--spacing(4.5)-var(--agent-progress-mark-size))/2)] grid size-(--agent-progress-mark-size) shrink-0 place-items-center [--agent-progress-glyph-disc:calc(var(--spacing)*4.5)] [--agent-progress-glyph-icon:calc(var(--spacing)*3)] [--agent-progress-glyph-square:calc(var(--spacing)*1.5)]",
          "group-data-[size=sm]/agent-progress:my-0 group-data-[size=sm]/agent-progress:[--agent-progress-glyph-disc:calc(var(--spacing)*4)] group-data-[size=sm]/agent-progress:[--agent-progress-glyph-icon:calc(var(--spacing)*2.5)]",
          (status === "active" ||
            status === "requires-action" ||
            status === "error") &&
            "my-0",
        )}
      >
        {icon ? (
          <span
            data-slot="agent-progress-task-icon"
            data-status={status}
            className="flex size-4 shrink-0 items-center justify-center text-muted-foreground group-data-[size=sm]/agent-progress:size-3.5 data-[status=active]:text-primary data-[status=error]:text-danger data-[status=requires-action]:text-primary [&_svg]:size-full"
          >
            {icon}
          </span>
        ) : (
          <MarkGlyphs glyph={status} />
        )}
      </span>
    </span>
  );
}

// Every mark is drawn and stacked; the one for the status shows. Switching
// crossfades them, and the check draws its stroke.
function MarkGlyphs({ glyph }: { glyph: Glyph }) {
  const visible = (name: Glyph) => (glyph === name ? true : undefined);
  const disc =
    "grid size-(--agent-progress-glyph-disc) place-items-center rounded-full";
  const icon = "size-(--agent-progress-glyph-icon)";
  return (
    <>
      <span
        data-visible={visible("complete")}
        className={cn(
          disc,
          "bg-foreground/7 text-muted-foreground agent-progress-glyph",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          data-drawn={visible("complete")}
          className="size-2.5 stroke-[1.5px] agent-progress-check"
        >
          <path d="M3.5 7.5L7 11L13 4" pathLength={1} />
        </svg>
      </span>
      <span
        data-visible={visible("active")}
        className="grid size-(--agent-progress-mark-size) place-items-center rounded-full bg-primary-soft text-primary agent-progress-glyph"
      >
        {glyph === "active" ? (
          <Loader
            variant="ring"
            size="sm"
            aria-hidden="true"
            className="[--loader-size:calc(var(--agent-progress-mark-size)-var(--agent-progress-active-inset)*2)]"
          />
        ) : null}
      </span>
      <span
        data-visible={visible("requires-action")}
        className="grid size-(--agent-progress-mark-size) place-items-center rounded-full bg-primary-soft text-primary agent-progress-glyph"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="currentColor"
          className={icon}
        >
          <path d="M5 1.5A1.5 1.5 0 0 1 6.5 3v10A1.5 1.5 0 0 1 5 14.5H3A1.5 1.5 0 0 1 1.5 13V3A1.5 1.5 0 0 1 3 1.5zm8 0A1.5 1.5 0 0 1 14.5 3v10a1.5 1.5 0 0 1-1.5 1.5h-2A1.5 1.5 0 0 1 9.5 13V3A1.5 1.5 0 0 1 11 1.5z" />
        </svg>
      </span>
      <span
        data-visible={visible("error")}
        className="grid size-(--agent-progress-mark-size) place-items-center rounded-full bg-danger/15 text-danger agent-progress-glyph"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="currentColor"
          className={icon}
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M3.47 3.47a.75.75 0 0 1 1.06 0L8 6.94l3.47-3.47a.75.75 0 1 1 1.06 1.06L9.06 8l3.47 3.47a.75.75 0 1 1-1.06 1.06L8 9.06l-3.47 3.47a.75.75 0 0 1-1.06-1.06L6.94 8 3.47 4.53a.75.75 0 0 1 0-1.06"
          />
        </svg>
      </span>
      <span
        data-visible={visible("skipped")}
        className={cn(
          disc,
          "bg-foreground/7 text-muted-foreground agent-progress-glyph",
        )}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="currentColor"
          className="size-2.5"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M1.75 8a.75.75 0 0 1 .75-.75h11a.75.75 0 0 1 0 1.5h-11A.75.75 0 0 1 1.75 8"
          />
        </svg>
      </span>
      <span
        data-visible={visible("interrupted")}
        className={cn(
          disc,
          "bg-muted-foreground/12 before:size-(--agent-progress-glyph-square) before:rounded-xs before:bg-muted-foreground before:content-[''] agent-progress-glyph forced-colors:before:bg-[CanvasText]",
        )}
      ></span>
      <svg
        aria-hidden="true"
        data-visible={visible("pending")}
        viewBox="0 0 18 18"
        fill="none"
        className="size-(--agent-progress-glyph-disc) stroke-[1.25px] text-muted-foreground [stroke-dasharray:1] agent-progress-glyph"
      >
        <circle cx={9} cy={9} r={6.25} pathLength={20} stroke="currentColor" />
      </svg>
    </>
  );
}

// The task title. While the task is active it shows the task's `activeLabel`.
function AgentProgressTaskTitle({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  const { status, activeLabel } = use(AgentProgressTaskContext);
  return (
    <div
      data-slot="agent-progress-task-title"
      className={cn(
        "line-clamp-2 text-sm font-normal wrap-break-word text-foreground/86 [transition:color_var(--agent-progress-duration)_var(--agent-progress-ease)] group-data-[size=sm]/agent-progress:text-xs",
        "group-data-[status=active]/agent-progress-task:font-medium group-data-[status=active]/agent-progress-task:text-foreground group-data-[status=error]/agent-progress-task:font-medium group-data-[status=error]/agent-progress-task:text-foreground group-data-[status=requires-action]/agent-progress-task:font-medium group-data-[status=requires-action]/agent-progress-task:text-foreground",
        "group-data-[status=interrupted]/agent-progress-task:text-muted-foreground group-data-[status=pending]/agent-progress-task:text-muted-foreground/80 group-data-[status=skipped]/agent-progress-task:text-muted-foreground",
        className,
      )}
      {...props}
    >
      {status === "active" && activeLabel !== undefined
        ? activeLabel
        : children}
    </div>
  );
}

// One line of context, or the reason for an error.
function AgentProgressTaskDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-task-description"
      className={cn(
        "mt-1 text-xs wrap-break-word text-muted-foreground group-data-[size=sm]/agent-progress:text-[11px] group-data-[size=sm]/agent-progress:leading-4",
        className,
      )}
      {...props}
    />
  );
}

// Trailing text on the title line, such as the elapsed time. The task's
// `elapsed` renders one for you.
function AgentProgressTaskMeta({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-task-meta"
      className={cn(
        "col-start-2! row-start-1 text-xs leading-5 whitespace-nowrap text-muted-foreground tabular-nums group-data-[size=sm]/agent-progress:text-[11px] group-data-[size=sm]/agent-progress:leading-4",
        className,
      )}
      {...props}
    />
  );
}

// Buttons for the task. New actions unfold (after the pause mark on a
// requires-action task).
function AgentProgressTaskActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-task-actions-frame"
      className="grid grid-rows-[minmax(0,1fr)] overflow-clip [overflow-clip-margin:4px] agent-progress-unfold"
    >
      <div
        data-slot="agent-progress-task-actions"
        className={cn("mt-2 flex flex-wrap items-center gap-2", className)}
        {...props}
      />
    </div>
  );
}

// Detail under the task, such as a tool call.
function AgentProgressTaskContent({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-task-content"
      className={cn(
        "col-span-full mt-2 min-w-0 agent-progress-rise-in",
        className,
      )}
      {...props}
    />
  );
}

// Results of the run. Stays visible when the plan collapses.
function AgentProgressFooter({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="agent-progress-footer"
      className={cn(
        "flex flex-wrap items-center gap-2 border-t border-separator px-(--agent-progress-inset) pt-3 pb-4 group-data-[variant=plain]/agent-progress:pb-0 agent-progress-fade-in",
        className,
      )}
      {...props}
    />
  );
}

export type { AgentProgressStatus, AgentProgressTaskStatus };
export {
  AgentProgress,
  AgentProgressContent,
  AgentProgressFooter,
  AgentProgressHeader,
  AgentProgressHeaderAction,
  AgentProgressHeaderRow,
  AgentProgressIndicator,
  AgentProgressList,
  AgentProgressStatusMark,
  AgentProgressSummary,
  AgentProgressTask,
  AgentProgressTaskActions,
  AgentProgressTaskContent,
  AgentProgressTaskDescription,
  AgentProgressTaskIndicator,
  AgentProgressTaskMeta,
  AgentProgressTaskTitle,
  AgentProgressTitle,
};
