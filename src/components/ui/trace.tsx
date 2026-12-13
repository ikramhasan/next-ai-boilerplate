import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import * as React from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

// HeroUI Pro Reasoning + ChainOfThought.
// - A line is a chain-of-thought step: 14px text at 86% foreground, its
//   description 12px `muted`. A leading TraceIcon is the step mark: an 18px
//   disc (7% foreground) in a 20px lane, joined to the next mark by a 1px line
//   (muted at 26%; dashed at 45% after a running or pending step).
// - `running`: medium foreground title and a `primary-soft` 20px disc; a
//   line without a mark (such as a status label) gets the TextShimmer sweep.
//   `pending`: muted title, dotted ring. `error`: the mark turns `danger`.
// - The collapsible trigger is the Reasoning trigger: a 32px muted pill pulled
//   8px back so its text lines up with the content, filled with `default` at
//   60% on hover, and a 14px chevron that turns -180deg. The panel uses the
//   HeroUI Disclosure motion from Collapsible.
function Trace({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="trace"
      className={cn(
        "flex w-full min-w-0 flex-col gap-(--trace-gap) text-sm [--trace-gap:--spacing(2)] has-[[data-slot=trace-line]>[data-slot=trace-icon]:first-child]:[--trace-gap:--spacing(4)]",
        "*:has-[>[data-slot=trace-line]]:flex *:has-[>[data-slot=trace-line]]:w-fit *:has-[>[data-slot=trace-line]]:max-w-full *:has-[>[data-slot=trace-line]]:min-w-0 *:has-[>[data-slot=trace-line]]:rounded-md *:has-[>[data-slot=trace-line]]:text-left *:has-[>[data-slot=trace-line]]:no-highlight *:has-[>[data-slot=trace-line]]:outline-none *:has-[>[data-slot=trace-line]]:focus-visible:focus-ring",
        // The last step draws no line below its mark.
        "[&>:last-child>[data-slot=trace-line]>[data-slot=trace-icon]]:after:hidden! [&>[data-slot=trace-line]:last-child>[data-slot=trace-icon]]:after:hidden!",
        className,
      )}
      {...props}
    />
  );
}

function TraceLine({
  className,
  status,
  ...props
}: React.ComponentProps<"span"> & {
  status?: "running" | "error" | "pending";
}) {
  return (
    <span
      data-slot="trace-line"
      data-status={status}
      className={cn(
        "group/trace-line flex w-fit max-w-full min-w-0 items-center gap-3 text-sm leading-5 text-foreground/86 [transition:color_150ms_var(--ease-out-quint)] in-[a,button]:cursor-pointer in-[a:hover,button:hover]:text-foreground data-[status=error]:text-foreground data-[status=pending]:text-muted-foreground/80 data-[status=running]:font-medium data-[status=running]:text-foreground data-[status=running]:not-has-[>[data-slot=trace-icon]:first-child]:*:data-[slot=trace-title]:heroui-shimmer motion-reduce:transition-none",
        // Inside the collapsible trigger the line takes the trigger's color.
        "in-data-[slot=trace-collapsible-trigger]:gap-2 in-data-[slot=trace-collapsible-trigger]:text-inherit in-data-[slot=trace-collapsible-trigger]:data-[status=running]:text-inherit",
        className,
      )}
      {...props}
    />
  );
}

function TraceIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-icon"
      aria-hidden="true"
      className={cn(
        "relative flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-3.5 [[data-slot=trace-title]~&]:-ml-1",
        // Leading icon: the step mark and the line to the next step.
        "[[data-slot=trace-line]>&:first-child]:mx-px [[data-slot=trace-line]>&:first-child]:size-4.5 [[data-slot=trace-line]>&:first-child]:rounded-full [[data-slot=trace-line]>&:first-child]:bg-foreground/7 [[data-slot=trace-line]>&:first-child]:[transition:background-color_150ms_var(--ease-out-quint),color_150ms_var(--ease-out-quint)] [[data-slot=trace-line]>&:first-child]:[&_svg:not([class*='size-'])]:size-3 [[data-slot=trace-line]>&:first-child]:*:data-[slot=spinner]:size-3",
        "after:pointer-events-none after:absolute after:top-[calc(100%+1px)] after:left-1/2 after:hidden after:h-(--trace-gap) after:-translate-x-1/2 after:border-s after:border-muted-foreground/26 after:[transition:border-color_150ms_var(--ease-out-quint)] [[data-slot=trace-line]>&:first-child]:after:block",
        "group-data-[status=error]/trace-line:text-danger",
        "group-data-[status=running]/trace-line:[[data-slot=trace-line]>&:first-child]:m-0 group-data-[status=running]/trace-line:[[data-slot=trace-line]>&:first-child]:size-5 group-data-[status=running]/trace-line:[[data-slot=trace-line]>&:first-child]:bg-primary-soft group-data-[status=running]/trace-line:[[data-slot=trace-line]>&:first-child]:text-primary-soft-foreground group-data-[status=running]/trace-line:after:top-full",
        "group-data-[status=pending]/trace-line:[[data-slot=trace-line]>&:first-child]:border group-data-[status=pending]/trace-line:[[data-slot=trace-line]>&:first-child]:border-dotted group-data-[status=pending]/trace-line:[[data-slot=trace-line]>&:first-child]:border-muted-foreground group-data-[status=pending]/trace-line:[[data-slot=trace-line]>&:first-child]:bg-transparent",
        "group-data-[status=pending]/trace-line:after:border-dashed group-data-[status=pending]/trace-line:after:border-muted-foreground/45 group-data-[status=running]/trace-line:after:border-dashed group-data-[status=running]/trace-line:after:border-muted-foreground/45",
        className,
      )}
      {...props}
    />
  );
}

function TraceTitle({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-title"
      className={cn("min-w-0 truncate motion-reduce:shimmer-none", className)}
      {...props}
    />
  );
}

function TraceDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="trace-description"
      className={cn(
        "-ms-1 shrink-0 text-xs font-normal text-muted-foreground tabular-nums",
        // In the trigger it is the emphasized duration ("Thought for 6s").
        "in-data-[slot=trace-collapsible-trigger]:-ms-1 in-data-[slot=trace-collapsible-trigger]:text-sm in-data-[slot=trace-collapsible-trigger]:font-medium in-data-[slot=trace-collapsible-trigger]:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TraceCollapsible({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Collapsible>, "open"> &
  (
    | { open?: undefined }
    | {
        open: boolean;
        onOpenChange: NonNullable<
          React.ComponentProps<typeof Collapsible>["onOpenChange"]
        >;
      }
  )) {
  return (
    <Collapsible
      data-slot="trace-collapsible"
      className={cn("flex w-full min-w-0 flex-col", className)}
      {...props}
    />
  );
}

// The Reasoning trigger pill, shared with `reasoning.tsx`.
const traceCollapsibleTriggerClassName =
  "-ms-2 inline-flex min-h-8 w-fit max-w-[calc(100%+--spacing(2))] min-w-0 cursor-pointer items-center gap-2 rounded-[10px] px-2 text-left text-sm font-medium text-muted-foreground [transition:background-color_150ms_var(--ease-out-quint),color_150ms_var(--ease-out-quint)] hover:bg-default/60 hover:text-foreground focus-visible:text-foreground active:bg-default/60 active:text-foreground motion-reduce:transition-none";

function TraceCollapsibleTrigger({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsibleTrigger>) {
  return (
    <CollapsibleTrigger
      data-slot="trace-collapsible-trigger"
      className={cn(
        "group/trace-collapsible-trigger",
        traceCollapsibleTriggerClassName,
        className,
      )}
      {...props}
    >
      {children}
      <TraceIcon className="size-3.5 text-inherit transition-[rotate] duration-250 group-aria-expanded/trace-collapsible-trigger:-rotate-180 motion-reduce:transition-none">
        <ChevronDownIcon />
      </TraceIcon>
    </CollapsibleTrigger>
  );
}

function TraceCollapsibleContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsibleContent>) {
  return (
    <CollapsibleContent
      data-slot="trace-collapsible-content"
      className="min-w-0"
      {...props}
    >
      <div
        data-slot="trace-collapsible-content-inner"
        className={cn(
          "min-w-0 pt-2 text-sm wrap-break-word text-muted-foreground",
          className,
        )}
      >
        {children}
      </div>
    </CollapsibleContent>
  );
}

export {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  traceCollapsibleTriggerClassName,
};
