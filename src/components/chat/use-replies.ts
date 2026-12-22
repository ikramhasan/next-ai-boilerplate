"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { isMobileWidth } from "@/hooks/use-mobile";
import type { Passage } from "@/lib/chat-ui/passage";

/*
 * Replies to passages that wait in the composer, per chat: sent together
 * with its text as one message (`reply-format.ts`). Kept in localStorage
 * beside the draft (the same `chat-draft:` prefix, so whatever wipes drafts
 * wipes these), read after mount.
 *
 * One reply at a time is open for writing (`editing`): a new one, or one
 * already added. Leaving it keeps what was written; only an explicit
 * cancel (Escape, the close button) drops a new one.
 */

export interface Reply extends Passage {
  id: string;
  text: string;
}

export interface EditingReply extends Reply {
  /** Not added yet. */
  fresh: boolean;
  /** Shown because the pointer is on its passage: it takes no focus. */
  hover: boolean;
  /** Opened from the composer: bring its passage into view. */
  reveal: boolean;
  /** Written in the composer's place instead of beside the passage. */
  docked: boolean;
}

const keyOf = (chatKey: string) => `chat-draft:${chatKey}:replies`;

function isReply(value: unknown): value is Reply {
  const reply = value as Partial<Reply> | null;
  return (
    typeof reply === "object" &&
    reply !== null &&
    typeof reply.id === "string" &&
    typeof reply.messageId === "string" &&
    typeof reply.start === "number" &&
    typeof reply.raw === "string" &&
    typeof reply.quote === "string" &&
    typeof reply.text === "string"
  );
}

function read(chatKey: string): Reply[] {
  try {
    const stored: unknown = JSON.parse(
      localStorage.getItem(keyOf(chatKey)) ?? "[]",
    );
    return Array.isArray(stored) ? stored.filter(isReply) : [];
  } catch {
    return [];
  }
}

function write(chatKey: string, replies: readonly Reply[]) {
  try {
    if (replies.length > 0) {
      localStorage.setItem(keyOf(chatKey), JSON.stringify(replies));
    } else {
      localStorage.removeItem(keyOf(chatKey));
    }
  } catch {
    // Storage full or unavailable: the replies just aren't kept.
  }
}

/** On a touch screen the keyboard and the selection's own menu need room. */
function isDocked(): boolean {
  return isMobileWidth() || window.matchMedia("(pointer: coarse)").matches;
}

/** `items` with what is being written; `keep`: a new reply is added. */
function settled(
  items: readonly Reply[],
  editing: EditingReply | null,
  keep: boolean,
): readonly Reply[] {
  const text = editing?.text.trim();
  if (!(editing && text)) {
    return items;
  }
  if (!editing.fresh) {
    const added = items.find((item) => item.id === editing.id);
    return added && added.text !== text
      ? items.map((item) => (item === added ? { ...item, text } : item))
      : items;
  }
  const { id, messageId, start, raw, quote } = editing;
  return keep ? [...items, { id, messageId, start, raw, quote, text }] : items;
}

export function useReplies(chatKey: string) {
  const [items, setItems] = useState<readonly Reply[]>([]);
  const [editing, setEditing] = useState<EditingReply | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);

  const load = useEffectEvent((key: string) => {
    const stored = read(key);
    setItems((current) => (current.length > 0 ? current : stored));
  });
  useEffect(() => {
    load(chatKey);
  }, [chatKey]);

  // Another tab added, changed or sent them.
  const follow = useEffectEvent(() => {
    const stored = read(chatKey);
    setItems(stored);
    setEditing((current) =>
      current &&
      !current.fresh &&
      !stored.some((item) => item.id === current.id)
        ? null
        : current,
    );
  });
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === keyOf(chatKey) || event.key === null) {
        follow();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [chatKey]);

  function save(next: readonly Reply[]) {
    if (next !== items) {
      setItems(next);
      write(chatKey, next);
    }
  }

  function close({ keep }: { keep: boolean }) {
    save(settled(items, editing, keep));
    setEditing(null);
  }

  // Leaving the chat (or its screen being kept hidden) keeps the reply.
  const leave = useEffectEvent(() => close({ keep: true }));
  useEffect(() => () => leave(), []);

  return {
    items,
    editing,
    /** There is something to send, or being written. */
    pending: items.length > 0 || editing !== null,
    /** The reply under the pointer in the composer. */
    pointed,
    point: setPointed,
    /** Start a reply to a passage. */
    begin: (passage: Passage) => {
      save(settled(items, editing, true));
      setEditing({
        ...passage,
        id: crypto.randomUUID(),
        text: "",
        fresh: true,
        hover: false,
        reveal: false,
        docked: isDocked(),
      });
    },
    /** Open one that was added. */
    open: (id: string, how: { hover?: boolean; reveal?: boolean } = {}) => {
      const next = settled(items, editing, true);
      const reply = next.find((item) => item.id === id);
      save(next);
      setEditing(
        reply
          ? {
              ...reply,
              fresh: false,
              hover: how.hover ?? false,
              reveal: how.reveal ?? false,
              docked: isDocked(),
            }
          : null,
      );
    },
    /** The open one is being used, not just looked at. */
    engage: () =>
      setEditing((current) =>
        current?.hover ? { ...current, hover: false } : current,
      ),
    write: (text: string) =>
      setEditing((current) => (current ? { ...current, text } : current)),
    close,
    remove: (id: string) => {
      save(items.filter((item) => item.id !== id));
      setPointed(null);
      if (editing?.id === id) {
        setEditing(null);
      }
    },
    /** Every reply, the open one included, to send; none are left. */
    take: (): readonly Reply[] => {
      const all = settled(items, editing, true);
      setItems([]);
      write(chatKey, []);
      setEditing(null);
      setPointed(null);
      return all;
    },
  };
}

export type Replies = ReturnType<typeof useReplies>;
