"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader } from "@/components/ui/loader";
import { TextShimmer } from "@/components/ui/text-shimmer";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  traceCollapsibleTriggerClassName,
} from "@/components/ui/trace";

// HeroUI Pro Reasoning: a collapsible block with the model's thinking. It
// opens when the first content streams in and collapses 1s after the run
// completes (unless the user toggled it, and only once focus leaves it).
// - Root and panel are the Trace collapsible (same look as `trace.tsx`): the
//   root fills its container with no background; the panel is the HeroUI
//   Disclosure motion with an 8px top gap (none while the body is empty) and
//   14px `muted` body text. Collapsed panels use `hidden="until-found"`.
// - Trigger: a 32px pill inside an h3, 8px inline padding pulled back 8px so
//   the text lines up with the content, radius 1.25x (10px), 14px medium
//   `muted` text, 8px gaps, `default` at 60% and foreground text on hover and
//   press, colors over 150ms `ease-out-quint`.
// - Loader: a 16px `grid` Loader in `primary` while streaming. When the run
//   ends it fades out and its width and gap collapse over 150ms, then it
//   unmounts.
// - Label: "Thinking" with the TextShimmer sweep while streaming, then
//   "Thought for <duration>" with the duration in foreground and tabular
//   figures. A new status fades the label in over 150ms (`@starting-style`).
// - Indicator: a 14px chevron that turns -180deg in 250ms (Disclosure).

type ReasoningStatus = "streaming" | "complete" | "stopped" | "error";

interface ReasoningLabelRenderProps {
  status: ReasoningStatus;
  isStreaming: boolean;
  duration: string | undefined;
  defaultChildren: ReactNode;
}

type ContentState = "none" | "initial" | "streamed";

interface ReasoningContextValue {
  status: ReasoningStatus;
  isStreaming: boolean;
  duration: string | undefined;
  setContent: Dispatch<SetStateAction<ContentState>>;
}

const ReasoningContext = createContext<ReasoningContextValue>({
  status: "complete",
  isStreaming: false,
  duration: undefined,
  setContent: () => {},
});

const isInterrupted = (status: ReasoningStatus) =>
  status === "stopped" || status === "error";

function Reasoning({
  status = "complete",
  duration,
  autoExpand = true,
  collapseDelay = 1000,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  className,
  children,
  ...props
}: Omit<
  CollapsiblePrimitive.Root.Props,
  "open" | "defaultOpen" | "onOpenChange"
> & {
  /** Run status of this block. Saved messages can leave it at "complete". */
  status?: ReasoningStatus;
  /** Formatted thinking time, such as "9s", shown once complete or stopped. */
  duration?: string;
  /** Open the trace when the first content streams in. */
  autoExpand?: boolean;
  /** Milliseconds before the automatic collapse. `Infinity` never collapses. */
  collapseDelay?: number;
  /** Controlled expanded state. */
  open?: boolean;
  /** Initial expanded state when uncontrolled. */
  defaultOpen?: boolean;
  /** Called when the expanded state changes, including the automatic open and collapse. */
  onOpenChange?: (open: boolean) => void;
}) {
  const isStreaming = status === "streaming";
  const isControlled = openProp !== undefined;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const open = isControlled ? openProp : uncontrolledOpen;

  const rootRef = useRef<HTMLDivElement>(null);
  const userToggled = useRef(false);
  const autoOpened = useRef(false);
  const [content, setContent] = useState<ContentState>("none");

  // Status transitions, tracked during render so Strict Mode's double effects
  // can't lose them. A stopped or failed run never collapses on its own, even
  // if "complete" follows.
  const [prevStatus, setPrevStatus] = useState(status);
  const [interrupted, setInterrupted] = useState(isInterrupted(status));
  const [collapsePending, setCollapsePending] = useState(false);
  if (status !== prevStatus) {
    setPrevStatus(status);
    if (isInterrupted(status)) {
      setInterrupted(true);
      setCollapsePending(false);
    } else if (
      status === "complete" &&
      prevStatus === "streaming" &&
      !interrupted
    ) {
      setCollapsePending(true);
    }
  }

  function applyOpen(next: boolean, notify = true) {
    if (!isControlled) setUncontrolledOpen(next);
    if (notify) onOpenChange?.(next);
  }

  const autoOpen = useEffectEvent((notify: boolean) => {
    if (!open) applyOpen(true, notify);
  });

  // Open on the first visible content while streaming. An uncontrolled root
  // that mounts mid-stream with content starts open without notifying.
  useEffect(() => {
    if (
      !isStreaming ||
      content === "none" ||
      !autoExpand ||
      userToggled.current ||
      autoOpened.current
    ) {
      return;
    }
    autoOpened.current = true;
    autoOpen(content === "streamed" || isControlled);
  }, [isStreaming, content, autoExpand, isControlled]);

  const collapse = useEffectEvent(() => {
    setCollapsePending(false);
    if (!userToggled.current && open) applyOpen(false);
  });

  // Collapse `collapseDelay` after the run completes, once focus has left.
  useEffect(() => {
    if (!collapsePending || !Number.isFinite(collapseDelay)) return;
    const root = rootRef.current;
    let waitingForBlur = false;
    const onFocusOut = (event: FocusEvent) => {
      if (
        event.relatedTarget instanceof Node &&
        root?.contains(event.relatedTarget)
      ) {
        return;
      }
      collapse();
    };
    const timer = setTimeout(() => {
      if (root?.contains(document.activeElement)) {
        waitingForBlur = true;
        root.addEventListener("focusout", onFocusOut);
      } else {
        collapse();
      }
    }, collapseDelay);
    return () => {
      clearTimeout(timer);
      if (waitingForBlur) root?.removeEventListener("focusout", onFocusOut);
    };
  }, [collapsePending, collapseDelay]);

  return (
    <ReasoningContext value={{ status, isStreaming, duration, setContent }}>
      <TraceCollapsible
        ref={rootRef}
        data-slot="reasoning"
        data-status={status}
        data-streaming={isStreaming || undefined}
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true;
          applyOpen(next);
        }}
        className={cn("text-sm", className)}
        {...props}
      >
        {children}
      </TraceCollapsible>
    </ReasoningContext>
  );
}

// The trigger button inside a heading. Without children it renders the
// loader, label, and chevron.
function ReasoningTrigger({
  headingLevel = 3,
  className,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props & {
  /** Level of the heading around the trigger. */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
}) {
  const Heading = `h${headingLevel}` as const;
  return (
    <Heading data-slot="reasoning-heading" className="flex min-w-0">
      <CollapsibleTrigger
        data-slot="reasoning-trigger"
        className={cn(traceCollapsibleTriggerClassName, className)}
        {...props}
      >
        {children ?? (
          <>
            <ReasoningLoader />
            <ReasoningLabel />
            <ReasoningIndicator />
          </>
        )}
      </CollapsibleTrigger>
    </Heading>
  );
}

// Shown while streaming, then fades out and unmounts. Pass a custom indicator
// (such as a Spinner) as children.
function ReasoningLoader({
  variant = "grid",
  size = "sm",
  className,
  ...props
}: React.ComponentProps<typeof Loader>) {
  const { isStreaming } = use(ReasoningContext);
  const [present, setPresent] = useState(isStreaming);
  if (isStreaming && !present) setPresent(true);

  useEffect(() => {
    if (isStreaming || !present) return;
    const timer = setTimeout(() => setPresent(false), 150);
    return () => clearTimeout(timer);
  }, [isStreaming, present]);

  if (!present) return null;
  return (
    <Loader
      data-slot="reasoning-loader"
      data-exiting={isStreaming ? undefined : ""}
      aria-hidden="true"
      variant={variant}
      size={size}
      className={cn(
        "size-(--loader-size) shrink-0 justify-center overflow-clip [transition-property:opacity,width,margin-inline-end] duration-150 ease-out-quint data-exiting:-me-2 data-exiting:w-0 data-exiting:opacity-0 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

type ReasoningTranslator = ReturnType<typeof useTranslations<"ui.reasoning">>;

function defaultLabel(
  t: ReasoningTranslator,
  status: ReasoningStatus,
  duration: string | undefined,
) {
  switch (status) {
    case "streaming":
      return <TextShimmer>{t("thinking")}</TextShimmer>;
    case "stopped":
      return duration
        ? t.rich("stoppedAfter", { duration: () => <ReasoningDuration /> })
        : t("stopped");
    case "error":
      return t("error");
    default:
      return duration
        ? t.rich("thoughtFor", { duration: () => <ReasoningDuration /> })
        : t("thoughtForAFewSeconds");
  }
}

// The status text. A function child receives `{ status, isStreaming,
// duration, defaultChildren }`.
function ReasoningLabel({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & {
  children?:
    | ReactNode
    | ((renderProps: ReasoningLabelRenderProps) => ReactNode);
}) {
  const t = useTranslations("ui.reasoning");
  const { status, isStreaming, duration } = use(ReasoningContext);
  const [prevStatus, setPrevStatus] = useState(status);
  const [swapped, setSwapped] = useState(false);
  if (status !== prevStatus) {
    setPrevStatus(status);
    setSwapped(true);
  }

  const defaultChildren = defaultLabel(t, status, duration);
  const content =
    typeof children === "function"
      ? children({ status, isStreaming, duration, defaultChildren })
      : (children ?? defaultChildren);

  return (
    <span
      // A new status remounts the label so it fades in.
      key={status}
      data-slot="reasoning-label"
      data-status={status}
      data-streaming={isStreaming || undefined}
      data-swapped={swapped || undefined}
      className={cn(
        "min-w-0 truncate transition-opacity duration-150 ease-out-quint motion-reduce:transition-none data-swapped:starting:opacity-0",
        className,
      )}
      {...props}
    >
      {content}
    </span>
  );
}

// The emphasized duration. Renders nothing when it is empty.
function ReasoningDuration({
  className,
  children,
  ...props
}: React.ComponentProps<"span">) {
  const { duration } = use(ReasoningContext);
  const content = children ?? duration;
  if (content === undefined || content === null || content === "") return null;
  return (
    <span
      data-slot="reasoning-duration"
      className={cn("text-foreground tabular-nums", className)}
      {...props}
    >
      {content}
    </span>
  );
}

// Points right while collapsed and turns up when open.
function ReasoningIndicator({
  className,
  ...props
}: React.ComponentProps<typeof ChevronRightIcon>) {
  return (
    <ChevronRightIcon
      data-slot="reasoning-indicator"
      aria-hidden="true"
      className={cn(
        "pointer-events-none size-3.5 shrink-0 text-inherit transition duration-250 group-aria-expanded/collapsible-trigger:-rotate-90 motion-reduce:transition-none",
        className,
      )}
      {...props}
    />
  );
}

function hasVisibleContent(element: HTMLElement) {
  return (element.textContent ?? "").trim().length > 0;
}

// The panel. It stays mounted (`hidden="until-found"`) so find in page can
// open it and the root can watch for the first streamed content.
function ReasoningContent({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  const { isStreaming, setContent } = use(ReasoningContext);
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    if (hasVisibleContent(body)) {
      setContent((value) => (value === "none" ? "initial" : value));
      return;
    }
    const observer = new MutationObserver(() => {
      if (!hasVisibleContent(body)) return;
      setContent((value) => (value === "none" ? "streamed" : value));
      observer.disconnect();
    });
    observer.observe(body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [setContent]);

  return (
    <TraceCollapsibleContent
      data-slot="reasoning-content"
      hiddenUntilFound
      className={cn("has-[>[data-slot=reasoning-body]:empty]:pt-0", className)}
      {...props}
    >
      <div
        ref={bodyRef}
        data-slot="reasoning-body"
        aria-busy={isStreaming || undefined}
        className="min-w-0"
      >
        {children}
      </div>
    </TraceCollapsibleContent>
  );
}

// Thinking text that keeps its line breaks. Renders nothing while empty and
// works outside a Reasoning.
function ReasoningText({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  // Models end reasoning blocks with blank lines, which `pre-wrap` would
  // draw as empty space before the next item. Trim for display only.
  const text = typeof children === "string" ? children.trim() : children;
  if (text === undefined || text === null || text === false || text === "") {
    return null;
  }
  return (
    <div
      data-slot="reasoning-text"
      className={cn(
        "text-sm whitespace-pre-wrap wrap-break-word text-muted-foreground",
        className,
      )}
      {...props}
    >
      {text}
    </div>
  );
}

export {
  Reasoning,
  ReasoningContent,
  ReasoningDuration,
  ReasoningIndicator,
  ReasoningLabel,
  ReasoningLoader,
  type ReasoningStatus,
  ReasoningText,
  ReasoningTrigger,
};
