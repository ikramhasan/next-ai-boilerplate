"use client";

import { FlaskConicalIcon, ImageUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Component,
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  startTransition,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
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
import type { RefusedEdit } from "@/lib/chat-ui/chat-session";
import type { RequestErrorInfo } from "@/lib/chat-ui/errors";
import {
  earlierOf,
  earlierWindow,
  heldWindow,
  openWindow,
  type WindowStart,
  windowAt,
  windowIndex,
} from "@/lib/chat-ui/message-window";
import type {
  MessageFeedbackRating,
  MessageFeedbackValue,
} from "@/lib/feedback/types";
import { BranchOrigin, type BranchOriginValue } from "./branch-origin";
import { AssistantMessage, type BranchInfo, TurnError } from "./chat-message";
import { ChatTrayProvider, type ChatTrayValue } from "./chat-tray";
import { CONTENT_WIDTH } from "./content-width";
import { ConversationTimeline } from "./conversation-timeline";
import { ReplyLayer, type ReplyLayerProps } from "./reply-layer";
import { type EditRefusal, UserTurn } from "./user-turn";

/*
 * The conversation column: the message list on the design system's
 * stick-to-bottom scroller (a sent message anchors near the top and the
 * answer grows under it; scrolled up, new tokens never pull the view; the
 * jump button brings it back), the new-chat welcome, the drop target for
 * files anywhere on the column, and the loading skeleton with the same
 * geometry. Presentational.
 *
 * The list mounts only the recent end of a long conversation, and earlier
 * turns as the reader scrolls up (`useMessageWindow`, `message-window.ts`).
 * Anything that addresses a message by id (a search result, the timeline,
 * the Home key) goes through the list, which mounts it first: never look a
 * message's element up from outside.
 */

export interface ConversationProps {
  messages: readonly ChatUIMessage[];
  /** The id of the assistant message being written, if any. */
  streamingId: string | null;
  /** Waiting for the first byte of a new answer. */
  submitted: boolean;
  branches?: Readonly<Record<string, Omit<BranchInfo, "onIndexChange">>>;
  /** Show another version; returns its id (null: there is none). */
  onBranchChange?: (messageId: string, index: number) => string | null;
  onRegenerate?: (messageId: string) => void;
  /** Send new text for a user message, as a new version; returns its id. */
  onEdit?: (messageId: string, text: string) => string | null;
  /** Nothing can be edited now (an answer is coming, offline). */
  editBlocked?: boolean;
  /** An edit the server refused: its editor is open, with `requestError`. */
  refusedEdit?: RefusedEdit | null;
  onEditCancel?: () => void;
  /** Continue from an answer in a new chat (`use-branch-off.ts`). */
  onBranchOff?: (messageId: string) => Promise<void>;
  /**
   * A branched chat: where it came from (null: deleted), shown after the
   * last message it was made with.
   */
  branchOrigin?: BranchOriginValue | null;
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
   * The messages the chat opened with. Only a question asked since then
   * is a scroll anchor (see `isScrollAnchor`).
   */
  openedWith?: ReadonlySet<string>;
  /** Messages that came by switching versions: history too. */
  switchedIn?: ReadonlySet<string>;
  /**
   * The first message the chat opened with: anything above it is history
   * too (the rest of a partial conversation, joined later).
   */
  openedFrom?: string | null;
  /**
   * `messages` are the conversation's end only (a hard load's seed): the
   * window keeps its first message by id, and reaching the top asks for
   * the rest (`onNeedEarlier`) instead of mounting more.
   */
  partial?: boolean;
  onNeedEarlier?: () => void;
  /**
   * What the latest answer waits for (`chat-tray.tsx`): only the message
   * it belongs to reads it.
   */
  tray?: ChatTrayValue | null;
  /**
   * Scroll to this message and highlight it briefly (a search result),
   * then call `onFocusHandled`. A message not in the list is ignored; one
   * not mounted yet is mounted first (the list opens with it mounted).
   */
  focusMessageId?: string | null;
  onFocusHandled?: () => void;
  /** Replying to passages; without it words can only be copied. */
  reply?: Omit<ReplyLayerProps, "viewportRef">;
  /** How many messages are mounted (`message-window.ts`), as it changes. */
  onWindowChange?: (mounted: number) => void;
}

// Every item has 8px of padding above and below: room for the search tint
// (`content-visibility` clips painting at the padding box). The padding is
// part of the layout, with the gap and the column's padding 16px and 8px
// smaller, not cancelled by a negative margin: the scroller measures the
// items' boxes, and a negative margin put its idea of where the content
// ends 8px past the real end, so the view shook by 8px each time it
// re-anchored a question while the answer grew. The scroller's margin
// makes up for the column's smaller padding, so it scrolls to the same
// places as before.
const ITEM = "py-2";
const COLUMN = "gap-2 pt-4 pb-8";
const SCROLL_MARGIN = 8;

// The tint of a message opened from search: on at once, then it fades
// (opacity only, so it stays off the main thread). Behind the content
// (`isolate`, `-z-10`), within the item's padding box.
const FOCUS_TINT =
  "relative isolate before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-2xl before:bg-primary-soft before:opacity-0 before:transition-opacity before:duration-700 before:ease-out data-search-focus:before:opacity-100 data-search-focus:before:duration-0";
function PendingAnswer() {
  return (
    <AssistantMessage
      message={{ id: "pending", role: "assistant", parts: [] }}
      streaming
      isLast
    />
  );
}

/** The messages that are history, not asked here (`ConversationProps`). */
type History = Pick<ConversationProps, "openedWith" | "switchedIn">;

/**
 * Whether a message anchors the view when it appears: a question asked
 * while the chat is open, never one it opened with or that came with
 * another version.
 *
 * The scroller scrolls to an anchor once when it is added, and on any
 * change that keeps the item count (the pending answer swapped for the
 * streaming one, a version switch) to the first anchor it has not
 * scrolled to yet. It never scrolled to the questions of a chat it opened
 * at its end, so that swap took the view up to the first question of the
 * thread. History is not an anchor; the scroller then finds none left.
 */
function isScrollAnchor(
  message: ChatUIMessage,
  { openedWith, switchedIn }: History,
): boolean {
  return (
    message.role === "user" &&
    !openedWith?.has(message.id) &&
    !switchedIn?.has(message.id)
  );
}

/** How long a message opened from search stays highlighted. */
const FOCUS_HIGHLIGHT_MS = 1600;

/**
 * Scrolls to `messageId` once (instantly: the user asked to go there) and
 * reports it for the highlight. Inside the scroller's provider. Rendered
 * once the message is mounted (`present`) or known not to be in the chat.
 */
function FocusMessage({
  messageId,
  present,
  toStart = false,
  viewportRef,
  onFocus,
  onHandled,
}: {
  messageId: string;
  present: boolean;
  /** Show it at the top, with what follows under it. */
  toStart?: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  onFocus: (messageId: string) => void;
  onHandled?: () => void;
}) {
  const { scrollToMessage } = useMessageScroller();
  const focus = useEffectEvent((id: string) => {
    if (present) {
      const viewport = viewportRef.current;
      const element = viewport?.querySelector(
        `[data-message-id="${CSS.escape(id)}"]`,
      );
      // A short message is centred; a long one shows from its start.
      const tall =
        element && viewport
          ? element.getBoundingClientRect().height > viewport.clientHeight * 0.6
          : true;
      scrollToMessage(id, {
        align: toStart || tall ? "start" : "center",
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

/** A version about to take a message's place in the list. */
interface VersionSwitch {
  from: string;
  to: string;
}

interface HoldVersionProps {
  change: VersionSwitch | null;
  messages: readonly ChatUIMessage[];
  viewportRef: RefObject<HTMLDivElement | null>;
  /** Puts a message this far below the top of the view. */
  place: (messageId: string, top: number) => void;
}

/**
 * Keeps a message where it is on screen while another version takes its
 * place. That version and everything after it are new rows, which the
 * scroller would answer by going to the end or to a question. So the old
 * row is measured right before the new ones reach the DOM (a class: see
 * `HoldView`), and the new one is put there through the scroller, which
 * keeps it there until the reader scrolls. Nothing is held while the
 * screen is hidden: it has no size then.
 */
class HoldVersion extends Component<HoldVersionProps> {
  override getSnapshotBeforeUpdate(previous: HoldVersionProps): number | null {
    const { change, messages, viewportRef } = this.props;
    const viewport = viewportRef.current;
    if (
      !(change && viewport) ||
      previous.messages === messages ||
      viewport.clientHeight === 0 ||
      !messages.some((message) => message.id === change.to) ||
      !previous.messages.some((message) => message.id === change.from)
    ) {
      return null;
    }
    return topInViewport(viewport, change.from);
  }

  override componentDidUpdate(
    _previous: HoldVersionProps,
    _state: unknown,
    top: number | null,
  ) {
    const { change, place } = this.props;
    if (change && top !== null) {
      // After the scroller's own answer to the new rows, a microtask it
      // queued as they were inserted.
      queueMicrotask(() => place(change.to, top));
    }
  }

  override render() {
    return null;
  }
}

/** `HoldVersion` inside the scroller's provider. */
function KeepSwitchedMessage(props: Omit<HoldVersionProps, "place">) {
  const { scrollToMessage } = useMessageScroller();
  return (
    <HoldVersion
      {...props}
      place={(messageId, top) => {
        const content = props.viewportRef.current?.querySelector(
          `[data-message-id="${CSS.escape(messageId)}"]`,
        )?.parentElement;
        if (content) {
          // The scroller measures its margin from the column's padding.
          const padding = Number.parseFloat(
            getComputedStyle(content).paddingTop,
          );
          scrollToMessage(messageId, {
            align: "start",
            behavior: "instant",
            scrollMargin: top - (padding || 0),
          });
        }
      }}
    />
  );
}

function versionsOf(
  id: string,
  branch: MessageRowProps["branch"],
  onBranchChange: ConversationProps["onBranchChange"],
): BranchInfo | undefined {
  return branch && onBranchChange
    ? {
        ...branch,
        onIndexChange: (next) => {
          onBranchChange(id, next);
        },
      }
    : undefined;
}

interface MessageRowProps {
  message: ChatUIMessage;
  streaming: boolean;
  isLast: boolean;
  busy: boolean;
  /** A scroll anchor (`isScrollAnchor`). */
  anchor: boolean;
  /** Never skipped by `content-visibility`. */
  visible: boolean;
  /** Opened from search: tinted for a moment. */
  highlighted: boolean;
  branch: Omit<BranchInfo, "onIndexChange"> | undefined;
  onBranchChange: ConversationProps["onBranchChange"];
  onRegenerate: ConversationProps["onRegenerate"];
  onEdit: ConversationProps["onEdit"];
  editBlocked: boolean;
  /** This message's edit, refused, and why. */
  refusal: EditRefusal | null;
  onEditCancel: ConversationProps["onEditCancel"];
  onBranchOff: ConversationProps["onBranchOff"];
  /** After this message the branch goes its own way (undefined: not here). */
  origin: ConversationProps["branchOrigin"];
  loadTrace: ConversationProps["loadTrace"];
  /** The rating; undefined: ratings are not shown at all. */
  feedback: MessageFeedbackValue | null | undefined;
  onRate: ConversationProps["onRate"];
  /** The composer's tray, for the message it belongs to (else null). */
  tray: ChatTrayValue | null;
}

/**
 * One message of the list. Its props are the message and plain values or
 * handlers that take its id, the same from one render of the list to the
 * next, so a streamed chunk or a keystroke re-renders only the rows whose
 * message or state changed. `memo` because the profile showed every row
 * rendering again on each chunk (3,183 ms of script while one answer
 * streamed into the 200-message thread against 293 ms in an empty chat,
 * perf/results/baseline.md); the compiler memoizes inside a component,
 * not the rows of a list.
 */
const MessageRow = memo(function MessageRow({
  message,
  streaming,
  isLast,
  busy,
  anchor,
  visible,
  highlighted,
  branch,
  onBranchChange,
  onRegenerate,
  onEdit,
  editBlocked,
  refusal,
  onEditCancel,
  onBranchOff,
  origin,
  loadTrace,
  feedback,
  onRate,
  tray,
}: MessageRowProps) {
  const id = message.id;
  const versions = versionsOf(id, branch, onBranchChange);
  return (
    <MessageScrollerItem
      messageId={id}
      scrollAnchor={anchor}
      data-search-focus={highlighted || undefined}
      className={`${ITEM} ${FOCUS_TINT} ${
        visible ? "[content-visibility:visible]" : ""
      }`}
    >
      {message.role === "user" ? (
        <UserTurn
          message={message}
          branch={versions}
          onEdit={onEdit ? (text) => onEdit(id, text) : undefined}
          blocked={editBlocked}
          refusal={refusal}
          onCancel={onEditCancel}
        />
      ) : (
        // The tray reaches only the message it belongs to: a change to it
        // re-renders that row alone.
        <ChatTrayProvider value={tray}>
          <AssistantMessage
            message={message}
            streaming={streaming}
            isLast={isLast}
            busy={busy}
            branch={versions}
            onRegenerate={onRegenerate ? () => onRegenerate(id) : undefined}
            onBranchOff={onBranchOff}
            feedback={
              feedback === undefined
                ? undefined
                : {
                    value: feedback,
                    onRate: onRate
                      ? (rating: MessageFeedbackRating | null) =>
                          onRate(id, rating)
                      : undefined,
                  }
            }
            loadTrace={loadTrace ? () => loadTrace(id) : undefined}
          />
        </ChatTrayProvider>
      )}
      <BranchOrigin origin={origin} />
    </MessageScrollerItem>
  );
});

/**
 * How far above the view the window's first message may come before the
 * turn before it is mounted, in screen heights: far enough that a steady
 * scroll never reaches the top of what is mounted (one turn is mounted per
 * frame while the first message stays that close).
 */
const EXTEND_AHEAD_SCREENS = 2;
/**
 * A chat that opens shorter than this (screen heights), a thread of short
 * messages, takes earlier turns at once, before its first paint.
 */
const OPEN_FILL_SCREENS = 1.5;

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type !== "button") ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

/**
 * The part of the conversation the list mounts (`message-window.ts`): its
 * last turns when it opens, earlier turns one per frame while the first
 * mounted message is near the view, and everything from a message at
 * once when something asks for it (`widen`, in a transition: a long
 * thread renders without freezing the page).
 */
function useMessageWindow(
  messages: readonly ChatUIMessage[],
  focusId: string | null,
  viewportRef: RefObject<HTMLDivElement | null>,
  /** An answer is arriving (its chunks would keep interrupting a transition). */
  live: boolean,
  /** `messages` are the conversation's end only (`ConversationProps`). */
  partial: boolean,
  needEarlier: () => void,
) {
  const [anchor, setAnchor] = useState<WindowStart>(() =>
    heldWindow(messages, openWindow(messages, focusId), partial),
  );
  const start = windowIndex(messages, anchor);
  // Found elsewhere (the rest of the conversation joined above it): keep
  // the index current, so a later fallback (`windowIndex`) starts there.
  if (anchor.id !== null && start !== anchor.index) {
    if (messages[start]?.id === anchor.id) {
      setAnchor({ id: anchor.id, index: start });
    }
  }
  const firstId = messages[start]?.id ?? null;
  const more = start > 0 || partial;

  // A turn renders in a transition, in slices between frames (a turn with
  // highlighted code took one 67 ms frame at 1x and 130 ms ones at 4x when
  // rendered at once). Not while an answer streams: each chunk would
  // restart it, and the reader would reach the top of what is mounted.
  // At the top of a partial conversation the rest is asked for; it joins
  // above, and the watch below goes on from there.
  const extend = useEffectEvent((now: boolean) => {
    if (start === 0) {
      if (partial) {
        needEarlier();
      }
      return;
    }
    const next = earlierWindow(messages, start);
    const grow = (current: WindowStart) => earlierOf(messages, current, next);
    if (now || live) {
      setAnchor(grow);
    } else {
      startTransition(() => setAnchor(grow));
    }
  });
  const firstElement = (id: string) =>
    viewportRef.current?.querySelector<HTMLElement>(
      `[data-message-id="${CSS.escape(id)}"]`,
    ) ?? null;

  // Opening: fill the screen before the first paint (short messages). A
  // partial conversation asks for the rest and fills when it is in.
  const opening = useRef(true);
  const fill = useEffectEvent((wantsMore: boolean) => {
    if (!opening.current) {
      return;
    }
    const viewport = viewportRef.current;
    if (
      wantsMore &&
      viewport &&
      viewport.clientHeight > 0 &&
      viewport.scrollHeight < viewport.clientHeight * OPEN_FILL_SCREENS
    ) {
      extend(true);
      return;
    }
    opening.current = false;
  });
  // `start` too: it moves when the rest of a partial conversation joins
  // above (the first message stays the same).
  useLayoutEffect(() => {
    if (firstId !== null) {
      fill(start > 0 || partial);
    }
  }, [firstId, start, partial]);

  // Then a turn at a time while the first message is near the view. The
  // view stays where it is when items are added above: the browser's
  // scroll anchoring, or the scroller's `preserveScrollOnPrepend` where
  // there is none (and at the very top).
  const watch = useEffectEvent((id: string, wantsMore: boolean) => {
    const viewport = viewportRef.current;
    const first = firstElement(id);
    if (!(wantsMore && viewport && first)) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          extend(false);
        }
      },
      {
        root: viewport,
        rootMargin: `${Math.ceil(viewport.clientHeight * EXTEND_AHEAD_SCREENS)}px 0px 0px 0px`,
      },
    );
    observer.observe(first);
    return () => observer.disconnect();
  });
  // Again once the rest of a partial conversation is in: what came near
  // the view meanwhile is mounted then.
  useEffect(
    () => (firstId === null ? undefined : watch(firstId, start > 0 || partial)),
    [firstId, start, partial],
  );

  return {
    start,
    more,
    /**
     * Mount everything from the turn of `index` on. Of a partial
     * conversation, the rest is asked for first (widen again once in).
     */
    widen: (index: number) => {
      if (index < start) {
        const next = heldWindow(messages, windowAt(messages, index), partial);
        startTransition(() =>
          setAnchor((current) => earlierOf(messages, current, next)),
        );
      } else if (partial) {
        needEarlier();
      }
    },
  };
}

/**
 * Home goes to the conversation's start, not the window's: everything is
 * mounted, then the view goes up (`ScrollToStart`). Any other scrolling
 * meanwhile cancels the trip.
 */
function useHomeKey(more: boolean, mountAll: () => void) {
  const [toStart, setToStart] = useState(false);
  const cancel = () => {
    if (toStart) {
      setToStart(false);
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Home") {
      cancel();
      return;
    }
    if (
      !more ||
      event.defaultPrevented ||
      event.altKey ||
      event.shiftKey ||
      isTextField(event.target)
    ) {
      return;
    }
    event.preventDefault();
    setToStart(true);
    mountAll();
  };
  return {
    /** Mounted to the start and waiting to scroll there. */
    ready: toStart && !more,
    /** Asked to go to the start, not mounted to it yet. */
    waiting: toStart && more,
    done: () => setToStart(false),
    cancel,
    onKeyDown,
  };
}

/**
 * What asks for an earlier message: a search result (`focusId`), mounted
 * first, and the Home key. Of a partial conversation (its end only), a
 * message not here may be in the rest: it is asked for, and the focus or
 * the trip to the start goes on once it is in.
 */
function useReach(
  messages: readonly ChatUIMessage[],
  focusId: string | null,
  list: { start: number; more: boolean; partial: boolean },
  widen: (index: number) => void,
  needEarlier: () => void,
) {
  const { start, more, partial } = list;
  const focusIndex =
    focusId === null
      ? -1
      : messages.findIndex((message) => message.id === focusId);
  const widenTo = useEffectEvent((index: number) => widen(index));
  useEffect(() => {
    if (focusIndex >= 0 && focusIndex < start) {
      widenTo(focusIndex);
    }
  }, [focusIndex, start]);
  const focusPending = focusId !== null && focusIndex < 0 && partial;
  const askEarlier = useEffectEvent(() => needEarlier());
  useEffect(() => {
    if (focusPending) {
      askEarlier();
    }
  }, [focusPending]);

  const home = useHomeKey(more, () => widen(0));
  useEffect(() => {
    if (home.waiting && start > 0) {
      widenTo(0);
    }
  }, [home.waiting, start]);
  return { focusIndex, focusPending, home };
}

/**
 * The question asked since the chat opened, if it is the latest (never
 * skipped by `content-visibility`), and where history ends: the messages
 * above the first one the chat opened with (the rest of a partial
 * conversation) are history too, never scroll anchors.
 */
function askedSinceOpen(
  messages: readonly ChatUIMessage[],
  history: History,
  openedFrom: string | null | undefined,
) {
  const historyEnd = openedFrom
    ? Math.max(
        0,
        messages.findIndex((message) => message.id === openedFrom),
      )
    : 0;
  const index = messages.findLastIndex((message) => message.role === "user");
  const latest = messages[index];
  const askedId =
    latest && index >= historyEnd && isScrollAnchor(latest, history)
      ? latest.id
      : null;
  return { historyEnd, askedId };
}

/** Scrolls to the start once the whole conversation is mounted. */
function ScrollToStart({ onDone }: { onDone: () => void }) {
  const { scrollToStart } = useMessageScroller();
  const run = useEffectEvent(() => {
    scrollToStart({ behavior: "instant" });
    onDone();
  });
  useEffect(() => {
    run();
  }, []);
  return null;
}

interface HoldViewProps {
  /** The first mounted message. */
  firstId: string | null;
  viewportRef: RefObject<HTMLDivElement | null>;
}

interface HeldMessage {
  id: string;
  /** Its top, from the viewport's. */
  top: number;
}

function topInViewport(
  viewport: HTMLElement,
  messageId: string,
): number | null {
  const element = viewport.querySelector(
    `[data-message-id="${CSS.escape(messageId)}"]`,
  );
  return element
    ? element.getBoundingClientRect().top - viewport.getBoundingClientRect().top
    : null;
}

/**
 * Turns mounted above the view must not move it. The browser's scroll
 * anchoring does that, except in the frames after a script moved the view
 * (a jump to a search result): a turn mounted then pushed the result a
 * turn's height down, out of view half the time. So the message that was
 * first is measured right before the turns above it reach the DOM and
 * again right after, and the view is moved by what the browser left. A
 * class because only `getSnapshotBeforeUpdate` runs before the DOM
 * changes; reading the position first lets the browser apply its own
 * correction, so the two never add up.
 */
class HoldView extends Component<HoldViewProps> {
  override getSnapshotBeforeUpdate(
    previous: HoldViewProps,
  ): HeldMessage | null {
    const viewport = this.props.viewportRef.current;
    if (
      !viewport ||
      previous.firstId === null ||
      previous.firstId === this.props.firstId
    ) {
      return null;
    }
    const top = topInViewport(viewport, previous.firstId);
    return top === null ? null : { id: previous.firstId, top };
  }

  override componentDidUpdate(
    _previous: HoldViewProps,
    _state: unknown,
    held: HeldMessage | null,
  ) {
    const viewport = this.props.viewportRef.current;
    if (!(held && viewport)) {
      return;
    }
    const top = topInViewport(viewport, held.id);
    if (top !== null && Math.abs(top - held.top) >= 1) {
      viewport.scrollTop += top - held.top;
    }
  }

  override render() {
    return null;
  }
}

/** The message to mount: the one to focus, or an opened reply's. */
function reachedBy(
  focusId: string | null,
  reply: ConversationProps["reply"],
): string | null {
  const editing = reply?.replies.editing;
  return focusId ?? (editing?.reveal ? editing.messageId : null);
}

/**
 * The message to go to: a search result's (from outside), or a question
 * chosen in the timeline, reached the same way.
 */
function useDestination(
  given: string | null | undefined,
  onGivenReached: (() => void) | undefined,
) {
  const givenId = given ?? null;
  const [chosenId, choose] = useState<string | null>(null);
  return {
    focusId: givenId ?? chosenId,
    /** Chosen in the timeline. */
    chosen: givenId === null && chosenId !== null,
    choose,
    /** The reader scrolls on their own: not to the chosen question then. */
    cancel: () => choose(null),
    onReached: () => {
      choose(null);
      if (givenId !== null) {
        onGivenReached?.();
      }
    },
  };
}

/**
 * The message right above the one gone to. Its end shows at the top of the
 * view, so the browser holds its start still: mounted at the estimated
 * height (`content-visibility`), it then grew and pushed the other down.
 */
function idAbove(
  messages: readonly ChatUIMessage[],
  reachedId: string | null,
): string | undefined {
  return reachedId === null
    ? undefined
    : messages[messages.findIndex(({ id }) => id === reachedId) - 1]?.id;
}

/**
 * What the server refused last: an edit, shown in its message's editor
 * with the reason, or else a message, shown under the list. One object for
 * as long as the refusal stands: a row reads it.
 */
function useRefusal({
  messages,
  refusedEdit,
  requestError,
}: ConversationProps): {
  refusal: EditRefusal | null;
  requestError: RequestErrorInfo | null;
} {
  const [refusal, setRefusal] = useState<EditRefusal | null>(null);
  const error = requestError ?? null;
  // Its message can have left the list since (a version switched).
  if (
    !(
      refusedEdit &&
      messages.some((message) => message.id === refusedEdit.messageId)
    )
  ) {
    if (refusal) {
      setRefusal(null);
    }
    return { refusal: null, requestError: error };
  }
  if (
    refusal &&
    refusal.edit === refusedEdit &&
    refusal.error?.reason === error?.reason
  ) {
    return { refusal, requestError: null };
  }
  const next = { edit: refusedEdit, error };
  setRefusal(next);
  return { refusal: next, requestError: null };
}

function refusalFor(messageId: string, refusal: EditRefusal | null) {
  return refusal?.edit.messageId === messageId ? refusal : null;
}

/** The switch under way, and handlers that note one as it starts. */
function useVersionSwitch({ onBranchChange, onEdit }: ConversationProps) {
  const [change, setChange] = useState<VersionSwitch | null>(null);
  return {
    change,
    onBranchChange: onBranchChange
      ? (messageId: string, index: number) => {
          const to = onBranchChange(messageId, index);
          setChange(to === null ? null : { from: messageId, to });
          return to;
        }
      : undefined,
    onEdit: onEdit
      ? (messageId: string, text: string) => {
          const sent = onEdit(messageId, text);
          // If it is refused, the message comes back to where its new
          // version was.
          setChange(sent === null ? null : { from: sent, to: messageId });
          return sent;
        }
      : undefined,
  };
}

export function MessageList(props: ConversationProps) {
  const t = useTranslations("chat.conversation");
  const { messages, streamingId, submitted, busy } = props;
  const viewportRef = useRef<HTMLDivElement>(null);
  const { focusId, chosen, choose, cancel, onReached } = useDestination(
    props.focusMessageId,
    props.onFocusHandled,
  );
  const partial = props.partial ?? false;
  const needEarlier = useEffectEvent(() => props.onNeedEarlier?.());
  const { start, more, widen } = useMessageWindow(
    messages,
    focusId,
    viewportRef,
    streamingId !== null || submitted,
    partial,
    needEarlier,
  );
  const mounted = start === 0 ? messages : messages.slice(start);
  const mountedCount = mounted.length;
  const onWindowChange = useEffectEvent((count: number) => {
    props.onWindowChange?.(count);
  });
  useEffect(() => {
    onWindowChange(mountedCount);
  }, [mountedCount]);

  const { focusIndex, focusPending, home } = useReach(
    messages,
    // A reply opened from the composer: its message is mounted too, and the
    // layer scrolls to the passage.
    reachedBy(focusId, props.reply),
    { start, more, partial },
    widen,
    needEarlier,
  );

  const cancelTrips = () => {
    cancel();
    home.cancel();
  };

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
  // Out of view (a kept screen hidden), the moment passes: it is not
  // tinted again when it shows.
  useEffect(() => () => setHighlighted(null), []);
  const aboveReachedId = idAbove(messages, focusId ?? highlighted);
  // Ratings show (read-only without `onRate`) when either is given.
  const rated = props.feedback !== undefined || props.onRate !== undefined;
  const last = messages.at(-1);
  const waiting = submitted && last?.role === "user";
  const lastCopiedId = messages.findLast(
    (message) => message.metadata?.branched,
  )?.id;
  const { historyEnd, askedId } = askedSinceOpen(
    messages,
    props,
    props.openedFrom,
  );
  const versions = useVersionSwitch(props);
  const { refusal, requestError } = useRefusal(props);
  return (
    <MessageScrollerProvider
      autoScroll
      defaultScrollPosition="end"
      scrollMargin={SCROLL_MARGIN}
    >
      <MessageScroller className="flex-1">
        {focusId !== null &&
        !focusPending &&
        (focusIndex < 0 || focusIndex >= start) ? (
          <FocusMessage
            messageId={focusId}
            present={focusIndex >= 0}
            toStart={chosen}
            viewportRef={viewportRef}
            onFocus={highlight}
            onHandled={onReached}
          />
        ) : null}
        {home.ready ? <ScrollToStart onDone={home.done} /> : null}
        <HoldView firstId={mounted[0]?.id ?? null} viewportRef={viewportRef} />
        <KeepSwitchedMessage
          change={versions.change}
          messages={messages}
          viewportRef={viewportRef}
        />
        <MessageScrollerViewport
          ref={viewportRef}
          aria-label={t("label")}
          aria-busy={streamingId !== null || submitted}
          className="overscroll-y-contain"
          onKeyDown={(event) => {
            cancel();
            home.onKeyDown(event);
          }}
          onWheel={cancelTrips}
          onTouchMove={cancelTrips}
          onPointerDown={cancelTrips}
        >
          <MessageScrollerContent
            role="none"
            className={`${CONTENT_WIDTH} ${COLUMN}`}
          >
            {mounted.map((message, offset) => {
              const isLast = start + offset === messages.length - 1;
              return (
                <MessageRow
                  key={message.id}
                  message={message}
                  streaming={message.id === streamingId}
                  isLast={isLast}
                  // Only the latest answer offers retry and regenerate.
                  busy={isLast && (busy ?? false)}
                  anchor={
                    start + offset >= historyEnd &&
                    isScrollAnchor(message, props)
                  }
                  // The streaming answer must never be skipped by
                  // `content-visibility`, or its height jumps when it
                  // scrolls in; nor the question just asked: added below
                  // the view, it would be measured at the estimated height
                  // when the scroller anchors it, then shrink; nor the one
                  // above a message gone to (`aboveReachedId`).
                  visible={[streamingId, askedId, aboveReachedId].includes(
                    message.id,
                  )}
                  highlighted={message.id === highlighted}
                  branch={props.branches?.[message.id]}
                  onBranchChange={versions.onBranchChange}
                  onRegenerate={props.onRegenerate}
                  onEdit={versions.onEdit}
                  editBlocked={props.editBlocked ?? false}
                  refusal={refusalFor(message.id, refusal)}
                  onEditCancel={props.onEditCancel}
                  onBranchOff={props.onBranchOff}
                  origin={
                    message.id === lastCopiedId ? props.branchOrigin : undefined
                  }
                  loadTrace={props.loadTrace}
                  feedback={
                    rated ? (props.feedback?.[message.id] ?? null) : undefined
                  }
                  onRate={props.onRate}
                  tray={
                    props.tray?.messageId === message.id ? props.tray : null
                  }
                />
              );
            })}
            {waiting ? (
              <MessageScrollerItem
                key="pending"
                messageId="pending"
                className={`${ITEM} [content-visibility:visible]`}
              >
                <PendingAnswer />
              </MessageScrollerItem>
            ) : null}
            {requestError ? (
              <MessageScrollerItem
                key="request-error"
                messageId="request-error"
                className={ITEM}
              >
                <div className="sm:ps-11">
                  <TurnError
                    error={requestError}
                    onRetry={props.onRetryRequest}
                    busy={busy}
                  />
                </div>
              </MessageScrollerItem>
            ) : null}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <ConversationTimeline
          messages={messages}
          viewportRef={viewportRef}
          onSelect={choose}
        />
        <MessageScrollerButton aria-label={t("jumpToLatest")} />
        {props.reply ? (
          <ReplyLayer viewportRef={viewportRef} {...props.reply} />
        ) : null}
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
