"use client";

import { ReplyIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { useMessageScroller } from "@/components/ui/message-scroller";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { type Passage, passageOf } from "@/lib/chat-ui/passage";
import { PassageMarks } from "@/lib/chat-ui/passage-marks";
import { ReplyEditor } from "./reply-editor";
import type { Replies } from "./use-replies";

/*
 * Replying to a passage of the conversation: selecting words shows "Reply"
 * beside them, which turns into the field; passages with a reply waiting in
 * the composer are highlighted, and pointing at one shows its reply.
 *
 * Part of the message list, which owns the messages' elements. It only
 * reads them: selections and highlights are ranges (`passage.ts`,
 * `passage-marks.ts`), found again whenever the messages' DOM changes.
 */

/** A selection is settled when it has not changed for this long. */
const SELECTION_SETTLE_MS = 200;
/** The pointer resting on a highlight, and leaving it for its popup. */
const HOVER_OPEN_MS = 80;
const HOVER_CLOSE_MS = 250;
/** Messages near a passage scrolled to take this long to find their height. */
const REVEAL_FRAMES = 30;
/** A tap on "Reply" may clear the selection before it clicks. */
const PRESS_MS = 400;

interface Selected {
  passage: Passage;
  range: Range;
  /** On a touch screen the system's own menu sits above the selection. */
  touch: boolean;
}

/** The words selected in the conversation, once the selection rests. */
function useSelectedPassage(viewportRef: RefObject<HTMLDivElement | null>) {
  const [selected, setSelected] = useState<Selected | null>(null);
  const read = useEffectEvent(() => {
    const selection = window.getSelection();
    const viewport = viewportRef.current;
    if (!(viewport && selection?.rangeCount) || selection.isCollapsed) {
      setSelected(null);
      return;
    }
    const range = selection.getRangeAt(0).cloneRange();
    const passage = passageOf(range, viewport);
    const touch = window.matchMedia("(pointer: coarse)").matches;
    setSelected(passage ? { passage, range, touch } : null);
  });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let dragging = false;
    let pressedAt = 0;
    const settle = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => read(), delay);
    };
    const onDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('[data-slot="reply-button"]')
      ) {
        pressedAt = event.timeStamp;
        return;
      }
      dragging = event.pointerType === "mouse";
    };
    const onUp = () => {
      if (dragging) {
        dragging = false;
        settle(0);
      }
    };
    const onChange = (event: Event) => {
      if (dragging || event.timeStamp - pressedAt < PRESS_MS) {
        return;
      }
      settle(window.getSelection()?.isCollapsed ? 0 : SELECTION_SETTLE_MS);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    document.addEventListener("selectionchange", onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      document.removeEventListener("selectionchange", onChange);
      setSelected(null);
    };
  }, []);
  return { selected, clear: () => setSelected(null) };
}

/** Keeps the highlights where their passages are. */
function useMarks(
  viewportRef: RefObject<HTMLDivElement | null>,
  { items, editing, pointed }: Replies,
) {
  const [marks] = useState(() => new PassageMarks());
  useEffect(() => {
    marks.setRoot(viewportRef.current);
  }, [marks, viewportRef]);
  const [anchor, setAnchor] = useState<{
    id: string;
    found: boolean;
    element: ReturnType<PassageMarks["anchor"]>;
  } | null>(null);
  const refresh = useEffectEvent(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const active = new Set(
      [editing?.id, pointed].filter((id) => id !== undefined && id !== null),
    );
    marks.update(
      viewport,
      editing?.fresh ? [...items, editing] : items,
      active,
    );
    setAnchor((current) => {
      const id = editing?.id;
      if (id === undefined) {
        return null;
      }
      const found = marks.has(id);
      return current?.id === id && current.found === found
        ? current
        : { id, found, element: marks.anchor(id) };
    });
  });
  const editingId = editing?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: what `refresh` reads
  useEffect(() => {
    refresh();
  }, [items, editingId, pointed]);
  const { scrollToMessage } = useMessageScroller();
  const revealed = useRef<string | null>(null);
  const revealing = useRef(0);
  // The scroller goes there first (it stops following the conversation's
  // end), then the passage is kept in view while the messages around it,
  // just mounted, are measured.
  const keepInView = (id: string, frames: number) => {
    cancelAnimationFrame(revealing.current);
    marks.reveal(id);
    if (frames > 0) {
      revealing.current = requestAnimationFrame(() =>
        keepInView(id, frames - 1),
      );
    }
  };
  useEffect(() => {
    const stop = () => cancelAnimationFrame(revealing.current);
    const viewport = viewportRef.current;
    viewport?.addEventListener("wheel", stop, { passive: true });
    viewport?.addEventListener("touchmove", stop, { passive: true });
    return () => {
      stop();
      viewport?.removeEventListener("wheel", stop);
      viewport?.removeEventListener("touchmove", stop);
    };
  }, [viewportRef]);
  const reveal = useEffectEvent(() => {
    if (!editing?.reveal) {
      revealed.current = null;
    } else if (revealed.current !== editing.id && marks.has(editing.id)) {
      revealed.current = editing.id;
      if (!marks.inView(editing.id)) {
        scrollToMessage(editing.messageId, {
          align: "start",
          behavior: "instant",
        });
        keepInView(editing.id, REVEAL_FRAMES);
      }
    }
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: a reply was opened
  useEffect(() => {
    reveal();
  }, [editingId, editing?.reveal]);
  // The messages' DOM changes as an answer streams, code is coloured and
  // earlier turns are mounted.
  const tracking = items.length > 0 || editing !== null;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!(tracking && viewport)) {
      return;
    }
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        refresh();
        reveal();
      });
    });
    observer.observe(viewport, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    refresh();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      marks.clear();
    };
  }, [tracking, viewportRef, marks]);
  return { marks, anchor };
}

/** Pointing at a highlight shows its reply; a click opens it for writing. */
function useMarkPointer(
  viewportRef: RefObject<HTMLDivElement | null>,
  marks: PassageMarks,
  replies: Replies,
  selecting: boolean,
) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const later = (delay: number, run: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(run, delay);
  };
  const { editing } = replies;
  const closeHovered = useEffectEvent(() => {
    // Asked when the time is up, not tracked by events: React reports the
    // pointer entering the popup before the browser reports it leaving the
    // conversation, so the later one would win.
    const onPopup = document.querySelector('[data-slot="reply-popover"]:hover');
    if (editing?.hover && !onPopup) {
      replies.close({ keep: true });
    }
  });
  const openHovered = useEffectEvent((id: string) => {
    if (!selecting && (!editing || editing.hover)) {
      replies.open(id, { hover: true });
    }
  });
  const over = useRef<string | null>(null);
  const onMove = useEffectEvent((event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.buttons !== 0) {
      return;
    }
    const id = marks.at(event.clientX, event.clientY);
    if (id === over.current) {
      return;
    }
    over.current = id;
    if (id === null) {
      later(HOVER_CLOSE_MS, () => closeHovered());
    } else if (editing?.id === id) {
      clearTimeout(timer.current);
    } else {
      later(HOVER_OPEN_MS, () => openHovered(id));
    }
  });
  const onLeave = useEffectEvent(() => {
    over.current = null;
    later(HOVER_CLOSE_MS, () => closeHovered());
  });
  const onClick = useEffectEvent((event: MouseEvent) => {
    if (
      (event.target instanceof Element &&
        event.target.closest("a, button, [role='button']")) ||
      !(window.getSelection()?.isCollapsed ?? true)
    ) {
      return;
    }
    const id = marks.at(event.clientX, event.clientY);
    if (id !== null) {
      clearTimeout(timer.current);
      replies.open(id);
    }
  });
  const any = replies.items.length > 0;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!(any && viewport)) {
      return;
    }
    const move = (event: PointerEvent) => onMove(event);
    const leave = () => onLeave();
    const click = (event: MouseEvent) => onClick(event);
    viewport.addEventListener("pointermove", move);
    viewport.addEventListener("pointerleave", leave);
    viewport.addEventListener("click", click);
    return () => {
      clearTimeout(timer.current);
      viewport.removeEventListener("pointermove", move);
      viewport.removeEventListener("pointerleave", leave);
      viewport.removeEventListener("click", click);
    };
  }, [any, viewportRef]);
  return {
    onPointerEnter: () => clearTimeout(timer.current),
    onPointerLeave: () => later(HOVER_CLOSE_MS, () => closeHovered()),
  };
}

export interface ReplyLayerProps {
  viewportRef: RefObject<HTMLDivElement | null>;
  replies: Replies;
  /** Send every reply, the open one included. */
  onSend: () => void;
  sendBlocked: boolean;
  /** The reply is added, deleted, sent or cancelled: where focus goes on. */
  onDone?: () => void;
}

export function ReplyLayer({
  viewportRef,
  replies,
  onSend,
  sendBlocked,
  onDone,
}: ReplyLayerProps) {
  const t = useTranslations("chat.reply");
  const { selected, clear } = useSelectedPassage(viewportRef);
  const { marks, anchor } = useMarks(viewportRef, replies);
  const hoverArea = useMarkPointer(
    viewportRef,
    marks,
    replies,
    selected !== null,
  );
  const { editing } = replies;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const writing = editing !== null && !editing.hover;
  const editingId = editing?.id;
  // A reply that was only shown is now opened (a click on its passage).
  // biome-ignore lint/correctness/useExhaustiveDependencies: another reply
  useEffect(() => {
    if (writing) {
      fieldRef.current?.focus();
    }
  }, [writing, editingId]);

  // Once the popup is gone: focus leaving it while it is open closes it,
  // which keeps the reply.
  const done = () => {
    if (onDone) {
      requestAnimationFrame(onDone);
    }
  };

  return (
    <>
      {selected && !writing ? (
        <Popover
          open
          onOpenChange={(open) => {
            if (!open) {
              clear();
            }
          }}
        >
          <PopoverContent
            data-slot="reply-button"
            aria-label={t("reply")}
            anchor={() => marks.anchorOf(() => selected.range)}
            side={selected.touch ? "bottom" : "top"}
            sideOffset={selected.touch ? 16 : 6}
            initialFocus={false}
            finalFocus={false}
            className="w-auto rounded-full p-1"
            // Keeps the selection while the button is pressed.
            onMouseDown={(event) => event.preventDefault()}
          >
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                replies.begin(selected.passage);
                clear();
                window.getSelection()?.removeAllRanges();
              }}
            >
              <ReplyIcon />
              {t("reply")}
            </Button>
          </PopoverContent>
        </Popover>
      ) : null}
      {editing && !editing.docked && anchor?.id === editing.id ? (
        <Popover
          key={editing.id}
          open
          onOpenChange={(open, details) => {
            if (!open) {
              const cancelled = details.reason === "escape-key";
              replies.close({ keep: !cancelled });
              if (cancelled && writing) {
                done();
              }
            }
          }}
        >
          <PopoverContent
            data-slot="reply-popover"
            aria-label={t("field")}
            anchor={anchor.element}
            side="top"
            sideOffset={6}
            initialFocus={editing.hover ? false : fieldRef}
            finalFocus={false}
            className="w-96 max-w-[calc(100vw-2rem)] p-1.5"
            {...hoverArea}
          >
            <ReplyEditor
              fieldRef={fieldRef}
              value={editing.text}
              fresh={editing.fresh}
              onValueChange={replies.write}
              onFocus={replies.engage}
              onAdd={() => {
                replies.close({ keep: true });
                done();
              }}
              onDelete={() => {
                replies.remove(editing.id);
                done();
              }}
              onSend={() => {
                onSend();
                done();
              }}
              sendBlocked={sendBlocked}
            />
          </PopoverContent>
        </Popover>
      ) : null}
    </>
  );
}
