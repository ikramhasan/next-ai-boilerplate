"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type WheelEvent as ReactWheelEvent,
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import { pickActiveSection } from "@/hooks/use-active-section";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { answerLine, questionLine } from "@/lib/chat-ui/turn-preview";

/*
 * The conversation's timeline: a tick for each question, at the left edge
 * of the chat. It shows while the pointer is left of the column (or the
 * keyboard is on it); a tick opens a card with the question and the start
 * of its answer, and a press goes there. Only with a mouse and where the
 * margin has room: never on a phone.
 *
 * It reads the messages, not the DOM, so turns that are not mounted
 * (`message-window.ts`) have ticks too; going to one is the list's job
 * (`onSelect`). Part of `MessageList`: inside its scroller, over the
 * viewport, which therefore neither sees the pointer on the ticks nor
 * scrolls from there on its own (`forwardWheel`).
 */

/** One question is no timeline. */
const MIN_TURNS = 2;
/** A question this far down the view (a share of it) is the one being read. */
const READING_LINE = 0.35;

interface TickProps {
  message: ChatUIMessage;
  /** The turn in view. */
  current: boolean;
  /** The one tick Tab stops at; the arrow keys reach the others. */
  tabStop: boolean;
  onSelect: (messageId: string) => void;
}

/**
 * `memo` for the same reason as `MessageRow`: the list renders on every
 * streamed chunk, and a long thread has a hundred of these.
 */
const Tick = memo(function Tick({
  message,
  current,
  tabStop,
  onSelect,
}: TickProps) {
  const t = useTranslations("chat.conversation");
  return (
    <HoverCardTrigger
      delay={0}
      closeDelay={100}
      payload={message.id}
      data-slot="timeline-tick"
      data-current={current || undefined}
      render={
        <button
          type="button"
          data-question-id={message.id}
          aria-label={questionLine(message) || t("timelineFiles")}
          aria-current={current || undefined}
          tabIndex={tabStop ? 0 : -1}
          onClick={() => onSelect(message.id)}
        />
      }
      className={cn(
        "flex h-2.5 w-7 shrink-0 items-center outline-none",
        // The tick: drawn at its full length and scaled, so growing it
        // under the pointer (and its neighbors a little) lays out nothing.
        "before:h-0.5 before:w-6 before:origin-left before:scale-x-[0.375] before:rounded-full before:bg-foreground/25 before:transition-[scale,background-color] before:duration-150 before:ease-out motion-reduce:before:transition-none",
        "[&:has(+[data-popup-open])]:before:scale-x-[0.65] [[data-popup-open]+&]:before:scale-x-[0.65]",
        "data-popup-open:before:scale-x-100 data-popup-open:before:bg-foreground/60",
        "data-current:before:bg-foreground focus-visible:before:bg-primary",
      )}
    />
  );
});

/** The question whose turn is in view, of those mounted in `viewport`. */
function currentTurn(
  viewport: HTMLElement,
  questionIds: ReadonlySet<string>,
): string | null {
  const top = viewport.getBoundingClientRect().top;
  const sections: { id: string; top: number }[] = [];
  for (const item of viewport.querySelectorAll<HTMLElement>(
    "[data-message-id]",
  )) {
    const id = item.dataset.messageId;
    if (id && questionIds.has(id)) {
      sections.push({ id, top: item.getBoundingClientRect().top - top });
    }
  }
  const atEnd =
    Math.ceil(viewport.scrollTop + viewport.clientHeight) >=
    viewport.scrollHeight;
  return (
    pickActiveSection(sections, viewport.clientHeight * READING_LINE, atEnd) ??
    null
  );
}

/** Whether a mouse is over the viewport, left of the column. */
function useMarginHover(
  viewportRef: RefObject<HTMLElement | null>,
  railRef: RefObject<HTMLElement | null>,
): boolean {
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const move = (event: PointerEvent) => {
      const rail = railRef.current;
      const column = viewport.querySelector(
        '[data-slot="message-scroller-content"]',
      );
      setHovered(
        event.pointerType === "mouse" &&
          // Not while selecting text past the column's edge.
          event.buttons === 0 &&
          // Not where there is no room for it (`display: none`).
          rail !== null &&
          rail.clientWidth > 0 &&
          column !== null &&
          event.clientX < column.getBoundingClientRect().left,
      );
    };
    const leave = () => setHovered(false);
    viewport.addEventListener("pointermove", move, { passive: true });
    viewport.addEventListener("pointerleave", leave);
    return () => {
      viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerleave", leave);
      leave();
    };
  }, [viewportRef, railRef]);
  return hovered;
}

/** The turn in view, followed only while the timeline shows. */
function useCurrentTurn(
  viewportRef: RefObject<HTMLElement | null>,
  questions: readonly ChatUIMessage[],
  shown: boolean,
): string | null {
  const [current, setCurrent] = useState<string | null>(null);
  const read = useEffectEvent(() => {
    const viewport = viewportRef.current;
    if (viewport) {
      setCurrent(
        currentTurn(viewport, new Set(questions.map((message) => message.id))),
      );
    }
  });
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!(shown && viewport)) {
      return;
    }
    let frame = requestAnimationFrame(() => {
      frame = 0;
      read();
    });
    const schedule = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        read();
      });
    };
    viewport.addEventListener("scroll", schedule, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("scroll", schedule);
    };
  }, [shown, viewportRef]);
  return current;
}

/** Up, Down, Home and End move between the ticks. */
function moveFocus(event: ReactKeyboardEvent<HTMLElement>) {
  const ticks = Array.from(event.currentTarget.querySelectorAll("button"));
  const at = ticks.indexOf(document.activeElement as HTMLButtonElement);
  const to = {
    ArrowUp: at - 1,
    ArrowDown: at + 1,
    Home: 0,
    End: ticks.length - 1,
  }[event.key];
  if (to !== undefined) {
    event.preventDefault();
    ticks[Math.min(Math.max(to, 0), ticks.length - 1)]?.focus();
  }
}

/** Pixels a wheel step stands for when the browser counts in lines. */
const WHEEL_LINE = 16;

export function ConversationTimeline({
  messages,
  viewportRef,
  onSelect,
}: {
  messages: readonly ChatUIMessage[];
  viewportRef: RefObject<HTMLDivElement | null>;
  /** Go to a question (it may not be mounted yet). */
  onSelect: (messageId: string) => void;
}) {
  const t = useTranslations("chat.conversation");
  const railRef = useRef<HTMLElement>(null);
  const [inside, setInside] = useState(false);
  const [focused, setFocused] = useState(false);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const near = useMarginHover(viewportRef, railRef);
  const shown = near || inside || focused || open;

  const questions = messages.filter((message) => message.role === "user");
  const current = useCurrentTurn(viewportRef, questions, shown);
  // While the focus is on a tick, that one: Tab then leaves the timeline.
  const stop = [focusedId, current].find((id) =>
    questions.some((message) => message.id === id),
  );
  const stopId = stop ?? questions.at(-1)?.id;

  // A thread with more ticks than fit: it shows with the current one in view.
  const revealCurrent = useEffectEvent(() => {
    const rail = railRef.current;
    const tick = rail?.querySelector<HTMLElement>("[data-current]");
    if (rail && tick && !inside) {
      rail.scrollTop = tick.offsetTop - rail.clientHeight / 2;
    }
  });
  useEffect(() => {
    if (shown && current) {
      revealCurrent();
    }
  }, [shown, current]);

  const forwardWheel = (event: ReactWheelEvent<HTMLElement>) => {
    const rail = event.currentTarget;
    const viewport = viewportRef.current;
    const { deltaY, deltaMode } = event;
    // More ticks than fit scroll first, to their end. Ctrl zooms the page.
    const railGoesOn =
      deltaY < 0
        ? rail.scrollTop > 0
        : Math.ceil(rail.scrollTop + rail.clientHeight) < rail.scrollHeight;
    if (!viewport || railGoesOn || event.ctrlKey) {
      return;
    }
    // The event tells the scroller the reader took over (it stops following
    // a streaming answer); one made by a script scrolls nothing itself.
    viewport.dispatchEvent(
      new WheelEvent("wheel", { deltaY, deltaMode, bubbles: true }),
    );
    viewport.scrollBy({
      top: deltaY * (deltaMode === 1 ? WHEEL_LINE : 1),
      behavior: "instant",
    });
  };

  if (questions.length < MIN_TURNS) {
    return null;
  }
  return (
    <div className="@container pointer-events-none absolute inset-0 z-10">
      <HoverCard open={open} onOpenChange={setOpen}>
        {({ payload }) => {
          const question = questions.find((message) => message.id === payload);
          const answer = question ? answerLine(messages, question.id) : "";
          return (
            <>
              <nav
                ref={railRef}
                aria-label={t("timeline")}
                data-slot="conversation-timeline"
                data-shown={shown || undefined}
                onPointerEnter={() => setInside(true)}
                onPointerLeave={() => setInside(false)}
                onFocus={(event) => {
                  setFocused(event.target.matches(":focus-visible"));
                  setFocusedId(event.target.dataset.questionId ?? null);
                }}
                onBlur={() => {
                  setFocused(false);
                  setFocusedId(null);
                }}
                onKeyDown={moveFocus}
                onWheel={forwardWheel}
                // At the chat's left edge; shown from the width where the
                // margin beside the column (`CONTENT_WIDTH`) holds it.
                className="absolute top-1/2 left-3 hidden max-h-[70%] -translate-y-1/2 flex-col overflow-y-auto overscroll-contain py-1 opacity-0 transition-opacity duration-150 ease-out scrollbar-none data-shown:pointer-events-auto data-shown:opacity-100 motion-reduce:transition-none @min-[53rem]:pointer-fine:flex"
              >
                {questions.map((message) => (
                  <Tick
                    key={message.id}
                    message={message}
                    current={message.id === current}
                    tabStop={message.id === stopId}
                    onSelect={onSelect}
                  />
                ))}
              </nav>
              <HoverCardContent
                side="right"
                data-slot="timeline-card"
                className="flex w-80 flex-col gap-1 px-3.5 py-3"
              >
                <span className="truncate font-medium">
                  {question
                    ? questionLine(question) || t("timelineFiles")
                    : null}
                </span>
                {answer ? (
                  // Without its code blocks' own masking in a recording.
                  <span
                    data-replay="hide"
                    className="line-clamp-3 text-muted-foreground wrap-anywhere"
                  >
                    {answer}
                  </span>
                ) : null}
              </HoverCardContent>
            </>
          );
        }}
      </HoverCard>
    </div>
  );
}
