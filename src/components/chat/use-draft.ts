"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/limits";

/*
 * The composer's text per chat, kept in localStorage so a reload, a closed
 * tab or a hop to another chat never loses it. Read after mount (the
 * server has no storage), written as you type, removed once sent.
 */

const PREFIX = "chat-draft:";

function read(key: string): string {
  try {
    return localStorage.getItem(PREFIX + key) ?? "";
  } catch {
    return "";
  }
}

function write(key: string, value: string) {
  try {
    if (value.trim()) {
      localStorage.setItem(PREFIX + key, value.slice(0, MAX_MESSAGE_CHARS));
    } else {
      localStorage.removeItem(PREFIX + key);
    }
  } catch {
    // Storage full or unavailable: the draft just isn't kept.
  }
}

export function clearDraft(key: string) {
  write(key, "");
}

/**
 * Put text into a chat's composer from another page (`new`: a new chat),
 * under what may be waiting there.
 */
export function addToDraft(key: string, text: string) {
  const waiting = read(key).trimEnd();
  write(key, waiting ? `${waiting}\n\n${text}` : text);
}

export function useDraft(key: string) {
  const [value, setValue] = useState("");
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  const load = useEffectEvent((draftKey: string) => {
    const stored = read(draftKey);
    // Keep anything typed before the draft loaded (an early keystroke).
    setValue((current) => current || stored);
    setLoadedKey(draftKey);
  });

  useEffect(() => {
    load(key);
  }, [key]);

  function change(next: string) {
    setValue(next);
    if (loadedKey === key) {
      write(key, next);
    }
  }

  return {
    value,
    setValue: change,
    /** A message comes back to be edited: above what was typed since. */
    putBack: (text: string) =>
      change([text, value].filter(Boolean).join("\n\n")),
    clear: () => {
      setValue("");
      write(key, "");
    },
  };
}
