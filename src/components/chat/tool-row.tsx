"use client";

import { cn } from "cn";
import { ChevronRightIcon, CircleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Collapsible, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader } from "@/components/ui/loader";
import { Spinner } from "@/components/ui/spinner";
import { TextShimmer } from "@/components/ui/text-shimmer";
import {
  TraceCollapsibleContent,
  traceCollapsibleTriggerClassName,
} from "@/components/ui/trace";

/*
 * One row of an answer, in the order things happened: "Thought for 4s",
 * "Searched the web", "Saved to memory", "Asked you 2 questions". Every
 * reasoning, tool call and answered request looks the same: a muted label,
 * an optional short fact ("09:30", "1 failed"), and a chevron when there is
 * something to open. Opened, it shows what the row was about in words,
 * behind a line down its start edge. Closed by default, and while it runs:
 * only the label changes.
 */

const chevronClassName =
  "pointer-events-none size-3.5 shrink-0 transition-[rotate] duration-250 ease-out-quint group-aria-expanded/collapsible-trigger:rotate-90 motion-reduce:transition-none rtl:-scale-x-100";

export interface ToolRowProps {
  label: ReactNode;
  /** A short fact after the label, such as "09:30". */
  detail?: string;
  /** The step failed: a danger mark before the label. */
  failed?: boolean;
  /** The model works in this row now: a loader and the shimmer. */
  live?: boolean;
  /** What the row opens to. Without it the row is a still line. */
  children?: ReactNode;
  /** `data-slot` of the row (tests and styles find rows by it). */
  slot?: string;
  /** `data-tool`: the tool's name, for a single call. */
  tool?: string;
  /** `data-state`: running, done or error. */
  state?: string;
  className?: string;
}

function RowLabel({
  label,
  detail,
  failed,
  live,
}: Pick<ToolRowProps, "label" | "detail" | "failed" | "live">) {
  return (
    <>
      {live ? (
        <Loader
          variant="grid"
          size="sm"
          aria-hidden="true"
          className="shrink-0"
        />
      ) : null}
      {failed && !live ? (
        <CircleAlertIcon
          aria-hidden
          className="size-3.5 shrink-0 text-danger"
        />
      ) : null}
      <span className="min-w-0 truncate">
        {live ? <TextShimmer>{label}</TextShimmer> : label}
      </span>
      {detail ? (
        <span className="shrink-0 text-xs font-normal text-muted-foreground/80 tabular-nums">
          {detail}
        </span>
      ) : null}
    </>
  );
}

export function ToolRow({
  label,
  detail,
  failed = false,
  live = false,
  children,
  slot = "tool-row",
  tool,
  state,
  className,
}: ToolRowProps) {
  const data = {
    "data-slot": slot,
    "data-tool": tool,
    "data-state": state,
  };
  if (!children) {
    return (
      <div
        {...data}
        aria-busy={live || undefined}
        className={cn(
          "flex min-h-8 max-w-full min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground",
          className,
        )}
      >
        <RowLabel label={label} detail={detail} failed={failed} live={live} />
      </div>
    );
  }
  return (
    <Collapsible {...data} className={cn("flex min-w-0 flex-col", className)}>
      <CollapsibleTrigger
        aria-busy={live || undefined}
        className={traceCollapsibleTriggerClassName}
      >
        <RowLabel label={label} detail={detail} failed={failed} live={live} />
        <ChevronRightIcon aria-hidden className={chevronClassName} />
      </CollapsibleTrigger>
      <TraceCollapsibleContent className="ms-1 mt-1 mb-2 flex flex-col gap-3 border-s-2 border-separator py-0.5 ps-3 leading-relaxed">
        {children}
      </TraceCollapsibleContent>
    </Collapsible>
  );
}

/**
 * One step inside an opened row: an icon, a sentence and a short fact; it
 * opens again when it has something of its own (a search's pages).
 */
export function ToolRowStep({
  icon,
  label,
  detail,
  state,
  live = false,
  children,
  tool,
}: {
  icon: ReactNode;
  label: string;
  detail?: string;
  state: "running" | "done" | "error";
  /** The step runs now (a snapshot passes false: it does not spin). */
  live?: boolean;
  children?: ReactNode;
  tool?: string;
}) {
  let mark = icon;
  if (live) {
    mark = <Spinner color="current" />;
  } else if (state === "error") {
    mark = <CircleAlertIcon className="text-danger" />;
  }
  const line = (
    <>
      <span
        aria-hidden="true"
        className="flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-3.5"
      >
        {mark}
      </span>
      <span className="min-w-0 truncate">
        {live ? <TextShimmer>{label}</TextShimmer> : label}
      </span>
      {detail ? (
        <span className="shrink-0 text-xs text-muted-foreground/80 tabular-nums">
          {detail}
        </span>
      ) : null}
    </>
  );
  const stepClassName =
    "flex min-w-0 items-center gap-2 text-sm text-foreground/86";
  if (!children || live) {
    return (
      <div
        data-slot="tool-row-step"
        data-tool={tool}
        data-state={state}
        className={stepClassName}
      >
        {line}
      </div>
    );
  }
  return (
    <Collapsible
      data-slot="tool-row-step"
      data-tool={tool}
      data-state={state}
      className="flex min-w-0 flex-col"
    >
      <CollapsibleTrigger
        className={cn(
          stepClassName,
          "group/collapsible-trigger w-fit max-w-full cursor-pointer rounded-md text-start outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring",
        )}
      >
        {line}
        <ChevronRightIcon
          aria-hidden
          className={cn(chevronClassName, "size-3 text-muted-foreground")}
        />
      </CollapsibleTrigger>
      <TraceCollapsibleContent className="ps-6 pt-1.5">
        {children}
      </TraceCollapsibleContent>
    </Collapsible>
  );
}

/**
 * Where the answer waits for the user: a pulsing dot and one line ("Waiting
 * for your approval"). The request itself is in the composer's tray; a line
 * whose tray was put away brings it back (`onClick`).
 */
export function WaitingLine({
  label,
  onClick,
  tool,
}: {
  label: string;
  onClick?: () => void;
  tool?: string;
}) {
  const content = (
    <>
      <span
        aria-hidden="true"
        className="mx-1 size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
      />
      <span className="min-w-0 truncate">{label}</span>
    </>
  );
  const className =
    "flex min-h-8 w-fit max-w-full min-w-0 items-center gap-2 text-sm font-medium text-muted-foreground";
  return onClick ? (
    <button
      type="button"
      data-slot="waiting-line"
      data-tool={tool}
      onClick={onClick}
      className={cn(
        className,
        "-ms-2 cursor-pointer rounded-[10px] px-2 no-highlight outline-none [transition:background-color_150ms_var(--ease-out-quint),color_150ms_var(--ease-out-quint)] hover:bg-default/60 hover:text-foreground focus-visible:focus-ring",
      )}
    >
      {content}
    </button>
  ) : (
    <div data-slot="waiting-line" data-tool={tool} className={className}>
      {content}
    </div>
  );
}
