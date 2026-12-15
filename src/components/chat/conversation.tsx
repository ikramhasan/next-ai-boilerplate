"use client";

import { FlaskConicalIcon, ImageUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  useMessageScroller,
} from "@/components/ui/message-scroller";
import {
  PromptSuggestion,
  PromptSuggestionItem,
  PromptSuggestionItems,
} from "@/components/ui/prompt-suggestion";
import type { RunData } from "@/components/ui/run-inspector";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { AskUserOutput } from "@/lib/ai/tools/schemas";
import type { RequestErrorInfo } from "@/lib/chat-ui/errors";
import type {
  MessageFeedbackRating,
  MessageFeedbackValue,
} from "@/lib/feedback/types";
import { AssistantMessage, type BranchInfo, TurnError } from "./chat-message";
import { CONTENT_WIDTH } from "./content-width";
import { UserMessage } from "./message-body";

/*
 * The conversation column: the message list on the design system's
 * stick-to-bottom scroller (a sent message anchors near the top and the
 * answer grows under it; scrolled up, new tokens never pull the view; the
 * jump button brings it back), the new-chat welcome, the drop target for
 * files anywhere on the column, and the loading skeleton with the same
 * geometry. Presentational.
 */

export interface ConversationProps {
  messages: readonly ChatUIMessage[];
  /** The id of the assistant message being written, if any. */
  streamingId: string | null;
  /** Waiting for the first byte of a new answer. */
  submitted: boolean;
  branches?: Readonly<Record<string, Omit<BranchInfo, "onIndexChange">>>;
  onBranchChange?: (messageId: string, index: number) => void;
  onRegenerate?: (messageId: string) => void;
  onApproval?: (approvalId: string, approved: boolean) => void;
  /** Answer an `askUser` call. */
  onAnswer?: (toolCallId: string, output: AskUserOutput) => void;
  /** Send a message for the user (the Connect card's "Continue"). */
  onSend?: (text: string) => void;
  loadTrace?: (messageId: string) => Promise<RunData | null>;
  /** Ratings by message id; with `onRate` the answers can be rated. */
  feedback?: Readonly<Record<string, MessageFeedbackValue | null>>;
  onRate?: (messageId: string, rating: MessageFeedbackRating | null) => void;
  /** A request the server refused (shown under the last message). */
  requestError?: RequestErrorInfo | null;
  onRetryRequest?: () => void;
  busy?: boolean;
  /** Shown instead of the list when there are no messages. */
  empty?: ReactNode;
  /**
   * Scroll to this message and highlight it briefly (a search result),
   * then call `onFocusHandled`. A message not in the list is ignored.
   */
  focusMessageId?: string | null;
  onFocusHandled?: () => void;
}

// The tint of a message opened from search: on at once, then it fades
// (opacity only, so it stays off the main thread). Behind the content
// (`isolate`, `-z-10`), within the item's padding box: `content-visibility`
// clips anything outside it.
const FOCUS_TINT =
  "relative isolate -my-2 py-2 before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-2xl before:bg-primary-soft before:opacity-0 before:transition-opacity before:duration-700 before:ease-out data-search-focus:before:opacity-100 data-search-focus:before:duration-0";
function PendingAnswer() {
  return (
    <AssistantMessage
      message={{ id: "pending", role: "assistant", parts: [] }}
      streaming
      isLast
    />
  );
}

/** How long a message opened from search stays highlighted. */
const FOCUS_HIGHLIGHT_MS = 1600;

/**
 * Scrolls to `messageId` once (instantly: the user asked to go there) and
 * reports it for the highlight. Inside the scroller's provider.
 */
function FocusMessage({
  messageId,
  present,
  onFocus,
  onHandled,
}: {
  messageId: string;
  present: boolean;
  onFocus: (messageId: string) => void;
  onHandled?: () => void;
}) {
  const { scrollToMessage } = useMessageScroller();
  const focus = useEffectEvent((id: string) => {
    if (present) {
      const element = document.querySelector(
        `[data-message-id="${CSS.escape(id)}"]`,
      );
      const viewport = element?.closest(
        '[data-slot="message-scroller-viewport"]',
      );
      // A short message is centred; a long one shows from its start.
      const tall =
        element && viewport
          ? element.getBoundingClientRect().height > viewport.clientHeight * 0.6
          : true;
      scrollToMessage(id, {
        align: tall ? "start" : "center",
        behavior: "instant",
      });
      onFocus(id);
    }
    onHandled?.();
  });
  useEffect(() => {
    focus(messageId);
  }, [messageId]);
  return null;
}

export function MessageList(props: ConversationProps) {
  const t = useTranslations("chat.conversation");
  const { messages, streamingId, submitted, busy } = props;
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const highlight = (messageId: string) => {
    setHighlighted(messageId);
  };
  useEffect(() => {
    if (!highlighted) {
      return;
    }
    const timer = setTimeout(() => setHighlighted(null), FOCUS_HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlighted]);
  const branchFor = (id: string): BranchInfo | undefined => {
    const info = props.branches?.[id];
    const onChange = props.onBranchChange;
    return info && onChange
      ? { ...info, onIndexChange: (next) => onChange(id, next) }
      : undefined;
  };
  const feedbackFor = (id: string) => {
    const onRate = props.onRate;
    if (!(props.feedback || onRate)) {
      return undefined;
    }
    return {
      value: props.feedback?.[id] ?? null,
      onRate: onRate
        ? (rating: MessageFeedbackRating | null) => onRate(id, rating)
        : undefined,
    };
  };
  const last = messages.at(-1);
  const waiting = submitted && last?.role === "user";
  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller className="flex-1">
        {props.focusMessageId ? (
          <FocusMessage
            messageId={props.focusMessageId}
            present={messages.some(
              (message) => message.id === props.focusMessageId,
            )}
            onFocus={highlight}
            onHandled={props.onFocusHandled}
          />
        ) : null}
        <MessageScrollerViewport
          aria-label={t("label")}
          aria-busy={streamingId !== null || submitted}
          className="overscroll-y-contain"
        >
          <MessageScrollerContent
            role="none"
            className={`${CONTENT_WIDTH} gap-6 pt-6 pb-10`}
          >
            {messages.map((message, index) => (
              <MessageScrollerItem
                key={message.id}
                messageId={message.id}
                scrollAnchor={message.role === "user"}
                data-search-focus={message.id === highlighted || undefined}
                // The streaming answer must never be skipped by
                // `content-visibility`, or its height jumps when it scrolls in.
                className={`${FOCUS_TINT} ${
                  message.id === streamingId
                    ? "[content-visibility:visible]"
                    : ""
                }`}
              >
                {message.role === "user" ? (
                  <UserMessage message={message} />
                ) : (
                  <AssistantMessage
                    message={message}
                    streaming={message.id === streamingId}
                    isLast={index === messages.length - 1}
                    busy={busy}
                    branch={branchFor(message.id)}
                    onRegenerate={
                      props.onRegenerate
                        ? () => props.onRegenerate?.(message.id)
                        : undefined
                    }
                    onApproval={props.onApproval}
                    onAnswer={props.onAnswer}
                    feedback={feedbackFor(message.id)}
                    onSend={props.onSend}
                    loadTrace={
                      props.loadTrace
                        ? () =>
                            props.loadTrace?.(message.id) ??
                            Promise.resolve(null)
                        : undefined
                    }
                  />
                )}
              </MessageScrollerItem>
            ))}
            {waiting ? (
              <MessageScrollerItem
                key="pending"
                messageId="pending"
                className="[content-visibility:visible]"
              >
                <PendingAnswer />
              </MessageScrollerItem>
            ) : null}
            {props.requestError ? (
              <MessageScrollerItem
                key="request-error"
                messageId="request-error"
              >
                <div className="sm:ps-11">
                  <TurnError
                    error={props.requestError}
                    onRetry={props.onRetryRequest}
                    busy={busy}
                  />
                </div>
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton aria-label={t("jumpToLatest")} />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

// --- New chat ----------------------------------------------------------------

/** The suggestions, by their keys in `chat.welcome.suggestions`. */
const SUGGESTIONS = ["explain", "draft", "plan", "review"] as const;

export function NewChatWelcome({
  name,
  onSuggestion,
}: {
  name?: string;
  onSuggestion: (prompt: string) => void;
}) {
  const t = useTranslations("chat.welcome");
  return (
    <div
      className={`${CONTENT_WIDTH} flex flex-1 flex-col justify-end pb-6 sm:justify-center sm:pb-10`}
    >
      <PromptSuggestion className="gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground sm:text-3xl">
            {name ? t("greetingNamed", { name }) : t("greeting")}
          </h1>
          <p className="text-sm text-pretty text-muted-foreground">
            {t("hint")}
          </p>
        </div>
        <PromptSuggestionItems>
          {SUGGESTIONS.map((key, index) => (
            <PromptSuggestionItem
              key={key}
              // Two on a phone keep the composer in reach.
              className={index >= 2 ? "max-sm:hidden" : undefined}
              onClick={() => onSuggestion(t(`suggestions.${key}.prompt`))}
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">
                  {t(`suggestions.${key}.title`)}
                </span>
                <span className="line-clamp-2 text-muted-foreground">
                  {t(`suggestions.${key}.prompt`)}
                </span>
              </span>
            </PromptSuggestionItem>
          ))}
        </PromptSuggestionItems>
      </PromptSuggestion>
    </div>
  );
}

// --- Banner, drop target -------------------------------------------------------

export function MockBanner() {
  const t = useTranslations("chat.conversation");
  return (
    <div
      role="note"
      className="flex items-center justify-center gap-1.5 px-4 py-1 text-xs text-pretty text-muted-foreground"
    >
      <FlaskConicalIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-warning"
      />
      <span>{t("mockBanner")}</span>
    </div>
  );
}

function hasFiles(event: DragEvent) {
  return event.dataTransfer?.types.includes("Files") ?? false;
}

/**
 * Takes files dropped anywhere on its area and pasted into it (while focus
 * is inside, e.g. the composer). Shows a quiet overlay while dragging.
 * Native listeners: the area is a drop target, not a control (the attach
 * button is the accessible way in).
 */
export function FileDropArea({
  onFiles,
  disabled = false,
  className,
  children,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations("chat.conversation");
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const take = useEffectEvent((files: File[]) => {
    if (!disabled && files.length > 0) {
      onFiles(files);
    }
  });
  const accepts = useEffectEvent(
    (event: DragEvent) => !disabled && hasFiles(event),
  );

  const attach = (element: HTMLDivElement | null) => {
    if (!element) {
      return;
    }
    const enter = (event: DragEvent) => {
      if (accepts(event)) {
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      }
    };
    const over = (event: DragEvent) => {
      if (accepts(event) && event.dataTransfer) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    };
    const leave = (event: DragEvent) => {
      if (accepts(event)) {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) {
          setDragging(false);
        }
      }
    };
    const drop = (event: DragEvent) => {
      if (!accepts(event)) {
        return;
      }
      depth.current = 0;
      setDragging(false);
      // The composer takes drops on itself (and tints while dragged over).
      if (
        event.target instanceof Element &&
        event.target.closest('[data-slot="prompt-input-shell"]')
      ) {
        return;
      }
      event.preventDefault();
      take(Array.from(event.dataTransfer?.files ?? []));
    };
    const paste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length > 0) {
        event.preventDefault();
        take(files);
      }
    };
    element.addEventListener("dragenter", enter);
    element.addEventListener("dragover", over);
    element.addEventListener("dragleave", leave);
    element.addEventListener("drop", drop);
    element.addEventListener("paste", paste);
    return () => {
      element.removeEventListener("dragenter", enter);
      element.removeEventListener("dragover", over);
      element.removeEventListener("dragleave", leave);
      element.removeEventListener("drop", drop);
      element.removeEventListener("paste", paste);
    };
  };

  return (
    <div ref={attach} className={`relative ${className ?? ""}`}>
      {children}
      <div
        aria-hidden="true"
        data-dragging={dragging || undefined}
        className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-primary bg-primary-soft/90 text-primary-soft-foreground opacity-0 transition-opacity duration-150 ease-out data-dragging:opacity-100 motion-reduce:transition-none"
      >
        <ImageUpIcon className="size-8" />
        <span className="text-sm font-medium">{t("dropFiles")}</span>
      </div>
    </div>
  );
}

// --- Skeleton --------------------------------------------------------------

/** The conversation while it loads: the same column, header and composer. */
export function ConversationSkeleton() {
  const t = useTranslations("chat.conversation");
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true">
      <span className="sr-only">{t("loading")}</span>
      <div
        className={`${CONTENT_WIDTH} flex flex-1 flex-col gap-8 overflow-hidden pt-6`}
      >
        <Skeleton className="ms-auto h-10 w-3/5 rounded-2xl" />
        <div className="flex gap-3">
          <div className="flex flex-1 flex-col gap-2.5 pt-1.5">
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-10/12" />
            <Skeleton className="h-4 w-7/12" />
          </div>
        </div>
        <Skeleton className="ms-auto h-10 w-2/5 rounded-2xl" />
        <div className="flex gap-3">
          <div className="flex flex-1 flex-col gap-2.5 pt-1.5">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-9/12" />
          </div>
        </div>
      </div>
      <div
        className={`${CONTENT_WIDTH} pb-[max(env(safe-area-inset-bottom),0.75rem)]`}
      >
        <Skeleton
          animation="none"
          className="h-28 rounded-2xl bg-field shadow-surface"
        />
      </div>
    </div>
  );
}
