"use client";

import { useEffect, useState } from "react";
import type { WaitingCall } from "@/lib/mcp/calls";

/*
 * What the chat's calls to the user's own servers are doing: how far they
 * are, and what a server asks the user. Read from the server while such a
 * call runs, and only then: the answer's stream says nothing until the call
 * is over.
 */

const EVERY_MS = 1500;
const NONE: readonly WaitingCall[] = [];

async function readCalls(chatId: string): Promise<WaitingCall[]> {
  const query = new URLSearchParams({ chat: chatId });
  const response = await fetch(`/api/mcp/calls?${query}`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`status ${response.status}`);
  }
  const body = (await response.json()) as { calls?: unknown };
  return Array.isArray(body.calls) ? (body.calls as WaitingCall[]) : [];
}

export interface ServerCalls {
  calls: readonly WaitingCall[];
  /** Read again now (a question was answered). */
  refresh: () => void;
}

export function useServerCalls(
  chatId: string | null,
  /** A call to a server is running in the chat's latest answer. */
  running: boolean,
): ServerCalls {
  const [calls, setCalls] = useState<readonly WaitingCall[]>(NONE);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (!(chatId && running)) {
      return;
    }
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      readCalls(chatId)
        .then((next) => {
          if (current) {
            setCalls(next);
          }
        })
        // Offline for a moment: what is shown stays.
        .catch(() => undefined)
        .finally(() => {
          if (current) {
            timer = setTimeout(look, EVERY_MS);
          }
        });
    };
    // `asked` starts it over at once.
    timer = setTimeout(look, asked > 0 ? 0 : EVERY_MS / 3);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [chatId, running, asked]);
  return {
    calls: running ? calls : NONE,
    refresh: () => setAsked((count) => count + 1),
  };
}
