"use client";

import type { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";
import { cn } from "cn";
import {
  BanIcon,
  CircleAlertIcon,
  ClockIcon,
  CoinsIcon,
  CreditCardIcon,
  type LucideIcon,
  PauseCircleIcon,
  RotateCcwIcon,
  ScrollTextIcon,
  ServerCrashIcon,
  WifiOffIcon,
} from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Spinner } from "@/components/ui/spinner";

// Chat error: the block shown in place of, or under, a failed assistant turn.
// A 12px-radius card like ChatTool's, with a 1px border in the tone at 30%
// (danger) or 40% (warning) over the tone's soft fill at 40%. A 16px tone
// icon in a 20px lane leads a 14px medium title and 13px muted description;
// below them a row of small buttons (retry first) and, optionally, a
// "Details" disclosure with the request id and error code in 11px mono rows.
//
// `kind` picks a preset (icon, tone, title, description, retry label) for
// the cases the chat hits: rate-limited, overloaded, refused,
// context-length, network, spend-limit, out-of-credits, paused, generic.
// Every part still takes children to override its preset. `out-of-credits`
// says what the sidebar's credit meter says when it is exhausted ("Out of
// credits", danger, the coin icon).
//
// The retry button never changes size: its labels ("Try again", "Try again
// in 12s", "Retrying") are stacked in one grid cell and the widest sets the
// width. With `retryAfter` it counts down once a second, stays disabled
// until zero, then enables and tells screen readers it can be used. The
// header (icon, title, description) is the live region (role="alert"), so
// the ticking countdown is never re-announced.
//
// Composition:
//   <ChatError kind="rate-limited">
//     <ChatErrorHeader>
//       <ChatErrorIcon />
//       <ChatErrorTitle /> <ChatErrorDescription />
//     </ChatErrorHeader>
//     <ChatErrorActions>
//       <ChatErrorRetry retryAfter={20} onClick={retry} />
//       <ChatErrorAction>Switch model</ChatErrorAction>
//     </ChatErrorActions>
//     <ChatErrorDetails>
//       <ChatErrorDetail label="Request">req_01JF…</ChatErrorDetail>
//     </ChatErrorDetails>
//   </ChatError>

type ChatErrorKind =
  | "rate-limited"
  | "overloaded"
  | "refused"
  | "context-length"
  | "network"
  | "spend-limit"
  | "out-of-credits"
  | "paused"
  | "generic";

type ChatErrorTone = "danger" | "warning";

interface ChatErrorPreset {
  icon: LucideIcon;
  tone: ChatErrorTone;
  title: string;
  description: string;
  retryLabel: string;
}

const chatErrorPresets: Record<ChatErrorKind, ChatErrorPreset> = {
  "rate-limited": {
    icon: ClockIcon,
    tone: "warning",
    title: "You're sending messages too quickly",
    description: "Wait a moment, then try again.",
    retryLabel: "Try again",
  },
  overloaded: {
    icon: ServerCrashIcon,
    tone: "warning",
    title: "The model is busy right now",
    description:
      "The provider is handling more requests than it can serve. Trying again usually works.",
    retryLabel: "Try again",
  },
  refused: {
    icon: BanIcon,
    tone: "warning",
    title: "The model declined to answer",
    description:
      "It wouldn't respond to this request. Rephrase it or try another model.",
    retryLabel: "Try again",
  },
  "context-length": {
    icon: ScrollTextIcon,
    tone: "warning",
    title: "This conversation is too long",
    description:
      "It no longer fits in the model's context window. Start a new chat or remove some attachments.",
    retryLabel: "Try again",
  },
  network: {
    icon: WifiOffIcon,
    tone: "danger",
    title: "Connection lost",
    description:
      "The response stopped before it finished. Check your connection.",
    retryLabel: "Try again",
  },
  "spend-limit": {
    icon: CreditCardIcon,
    tone: "danger",
    title: "You've reached today's limit",
    description:
      "The daily limit resets at 00:00 UTC. You can keep chatting then.",
    retryLabel: "Try again",
  },
  "out-of-credits": {
    icon: CoinsIcon,
    tone: "danger",
    title: "You're out of credits",
    description:
      "You've used all of your plan's credits, so new answers can't be written.",
    retryLabel: "Try again",
  },
  paused: {
    icon: PauseCircleIcon,
    tone: "warning",
    title: "Chat is paused",
    description:
      "New messages are switched off for everyone for now. Try again later.",
    retryLabel: "Try again",
  },
  generic: {
    icon: CircleAlertIcon,
    tone: "danger",
    title: "Something went wrong",
    description: "The response couldn't be generated.",
    retryLabel: "Try again",
  },
};

interface ChatErrorContextValue {
  kind: ChatErrorKind;
  tone: ChatErrorTone;
}

const ChatErrorContext = createContext<ChatErrorContextValue>({
  kind: "generic",
  tone: "danger",
});

function ChatError({
  kind = "generic",
  tone,
  className,
  ...props
}: ComponentProps<"div"> & {
  /** Which failure this is. Sets the default icon, tone, and copy. */
  kind?: ChatErrorKind;
  /** Overrides the preset's tone. */
  tone?: ChatErrorTone;
}) {
  const resolvedTone = tone ?? chatErrorPresets[kind].tone;
  return (
    <ChatErrorContext value={{ kind, tone: resolvedTone }}>
      <div
        data-slot="chat-error"
        data-kind={kind}
        data-tone={resolvedTone}
        className={cn(
          "group/chat-error flex w-full min-w-0 flex-col gap-3 rounded-xl border px-3.5 py-3 text-sm",
          "data-[tone=danger]:border-danger/30 data-[tone=danger]:bg-danger-soft/40 data-[tone=warning]:border-warning/40 data-[tone=warning]:bg-warning-soft/40",
          className,
        )}
        {...props}
      />
    </ChatErrorContext>
  );
}

// Icon + text. The icon takes the 20px lane; title and description stack.
function ChatErrorHeader({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="alert"
      data-slot="chat-error-header"
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] gap-x-2.5 gap-y-0.5 has-data-[slot=chat-error-icon]:grid-cols-[auto_minmax(0,1fr)]",
        className,
      )}
      {...props}
    />
  );
}

function ChatErrorIcon({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const { kind } = use(ChatErrorContext);
  const Icon = chatErrorPresets[kind].icon;
  return (
    <span
      data-slot="chat-error-icon"
      aria-hidden="true"
      className={cn(
        "row-span-2 flex h-5 w-4 items-center justify-center group-data-[tone=danger]/chat-error:text-danger group-data-[tone=warning]/chat-error:text-warning [&>svg]:size-4 [&>svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {children ?? <Icon />}
    </span>
  );
}

function ChatErrorTitle({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const { kind } = use(ChatErrorContext);
  return (
    <div
      data-slot="chat-error-title"
      className={cn(
        "min-w-0 leading-5 font-medium text-pretty wrap-break-word text-foreground",
        className,
      )}
      {...props}
    >
      {children ?? chatErrorPresets[kind].title}
    </div>
  );
}

function ChatErrorDescription({
  className,
  children,
  ...props
}: ComponentProps<"div">) {
  const { kind } = use(ChatErrorContext);
  return (
    <div
      data-slot="chat-error-description"
      className={cn(
        "col-start-[-2] min-w-0 text-[0.8125rem] leading-5 text-pretty wrap-break-word text-muted-foreground",
        className,
      )}
      {...props}
    >
      {children ?? chatErrorPresets[kind].description}
    </div>
  );
}

// The button row, lined up with the text (past the icon lane).
function ChatErrorActions({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-error-actions"
      className={cn(
        "flex flex-wrap items-center gap-2 in-[[data-slot=chat-error]:has([data-slot=chat-error-icon])]:ps-6.5",
        className,
      )}
      {...props}
    />
  );
}

function ChatErrorAction({
  variant = "ghost",
  size = "xs",
  className,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <Button
      data-slot="chat-error-action"
      variant={variant}
      size={size}
      className={cn(
        // Long (translated) labels wrap instead of leaving the card.
        "h-auto min-h-8 max-w-full py-1.5 text-start whitespace-normal md:min-h-7 md:py-1",
        variant === "ghost" && "text-muted-foreground hover:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

const retryLabelClassName =
  "col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 tabular-nums";

function countdownLabel(seconds: number) {
  return `Try again in ${seconds}s`;
}

// The retry button. `retryAfter` (seconds) disables it and counts down from
// that value, starting whenever the value changes; `pending` shows a spinner
// while the retry is in flight. The button keeps one width throughout.
function ChatErrorRetry({
  retryAfter,
  pending = false,
  onCountdownEnd,
  variant = "tertiary",
  size = "xs",
  disabled,
  className,
  children,
  ...props
}: ComponentProps<typeof Button> & {
  /** Seconds to wait before retrying (from a Retry-After header). */
  retryAfter?: number;
  /** A retry is in flight. */
  pending?: boolean;
  /** Called once when the countdown reaches zero. */
  onCountdownEnd?: () => void;
}) {
  const { kind } = use(ChatErrorContext);
  const label = children ?? chatErrorPresets[kind].retryLabel;
  const start = Math.max(0, Math.ceil(retryAfter ?? 0));

  // Restart the countdown when `retryAfter` changes (tracked during render).
  const [prevStart, setPrevStart] = useState(start);
  const [remaining, setRemaining] = useState(start);
  const [finished, setFinished] = useState(false);
  if (start !== prevStart) {
    setPrevStart(start);
    setRemaining(start);
    setFinished(false);
  }

  const end = useEffectEvent(() => {
    setFinished(true);
    onCountdownEnd?.();
  });

  useEffect(() => {
    if (remaining <= 0) return;
    const timer = setTimeout(() => {
      const next = remaining - 1;
      setRemaining(next);
      if (next === 0) end();
    }, 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  const waiting = remaining > 0;
  const state = pending ? "pending" : waiting ? "waiting" : "ready";

  return (
    <>
      <Button
        data-slot="chat-error-retry"
        data-state={state}
        variant={variant}
        size={size}
        disabled={disabled || waiting || pending}
        focusableWhenDisabled
        aria-busy={pending || undefined}
        className={cn("grid", className)}
        {...props}
      >
        {/* The label for every state sits in one grid cell, so the widest
            sets the width; only the current one is visible. */}
        <span
          data-slot="chat-error-retry-label"
          aria-hidden={state === "waiting" ? true : undefined}
          className={cn(
            retryLabelClassName,
            state === "waiting" && "invisible",
          )}
        >
          {pending ? <Spinner color="current" /> : <RotateCcwIcon />}
          {label}
        </span>
        {start > 0 ? (
          <>
            <span
              aria-hidden="true"
              className={cn(retryLabelClassName, "invisible")}
            >
              <ClockIcon />
              {countdownLabel(start)}
            </span>
            <span
              data-slot="chat-error-retry-countdown"
              aria-hidden="true"
              className={cn(retryLabelClassName, !waiting && "invisible")}
            >
              <ClockIcon />
              {countdownLabel(remaining)}
            </span>
          </>
        ) : null}
        {waiting ? (
          <span className="sr-only">
            {label}, available in {remaining} seconds
          </span>
        ) : null}
      </Button>
      <span aria-live="polite" className="sr-only">
        {finished && !waiting ? "You can try again now." : ""}
      </span>
    </>
  );
}

// "Details": a small disclosure with technical facts. Closed by default.
function ChatErrorDetails({
  label = "Details",
  className,
  children,
  ...props
}: CollapsiblePrimitive.Root.Props & {
  /** Trigger text. */
  label?: ReactNode;
}) {
  return (
    <Collapsible
      data-slot="chat-error-details"
      className={cn(
        "-mt-1 in-[[data-slot=chat-error]:has([data-slot=chat-error-icon])]:ps-6.5",
        className,
      )}
      {...props}
    >
      <CollapsibleTrigger
        data-slot="chat-error-details-trigger"
        className="-ms-1.5 inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-muted-foreground [transition:color_150ms_var(--ease-out-quint),background-color_150ms_var(--ease-out-quint)] hover:bg-default/60 hover:text-foreground motion-reduce:transition-none"
      >
        {label}
        <CollapsibleIndicator className="ms-0 size-3.5" />
      </CollapsibleTrigger>
      <CollapsibleContent data-slot="chat-error-details-content">
        <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-lg bg-fill px-2.5 py-2 font-mono text-[11px] leading-4">
          {children}
        </dl>
      </CollapsibleContent>
    </Collapsible>
  );
}

function ChatErrorDetail({
  label,
  className,
  children,
}: {
  label: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-slot="chat-error-detail" className={cn("contents", className)}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 wrap-anywhere text-foreground select-all">
        {children}
      </dd>
    </div>
  );
}

export {
  ChatError,
  ChatErrorAction,
  ChatErrorActions,
  ChatErrorDescription,
  ChatErrorDetail,
  ChatErrorDetails,
  ChatErrorHeader,
  ChatErrorIcon,
  type ChatErrorKind,
  ChatErrorRetry,
  ChatErrorTitle,
  type ChatErrorTone,
  chatErrorPresets,
};
