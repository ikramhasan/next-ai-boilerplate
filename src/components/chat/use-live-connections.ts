"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { listenForConnectionChanges } from "@/lib/connections/broadcast";
import type { ConnectionStatus } from "@/lib/connections/types";
import type { LiveStatuses } from "./connect-card-state";

/*
 * Today's connection status of a few apps, for the Connect card: read from
 * `/api/connections/status` on mount, when the tab regains focus or becomes
 * visible, and when another tab announces a connection change (the
 * callback page the card opened). Never polled on a timer. A failed read
 * keeps what was shown (the card falls back to the stored snapshot).
 */

/** The status route takes at most this many slugs per request. */
const MAX_SLUGS_PER_REQUEST = 10;

const STATUSES: ReadonlySet<string> = new Set<ConnectionStatus>([
  "connected",
  "not-connected",
  "ready",
]);

async function readStatuses(slugs: readonly string[]): Promise<LiveStatuses> {
  const chunks: string[][] = [];
  for (let index = 0; index < slugs.length; index += MAX_SLUGS_PER_REQUEST) {
    chunks.push(slugs.slice(index, index + MAX_SLUGS_PER_REQUEST));
  }
  const answers = await Promise.all(
    chunks.map(async (chunk) => {
      const query = new URLSearchParams({ toolkits: chunk.join(",") });
      const response = await fetch(`/api/connections/status?${query}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`status ${response.status}`);
      }
      return (await response.json()) as { toolkits?: unknown };
    }),
  );
  const statuses = new Map<string, ConnectionStatus>();
  for (const answer of answers) {
    if (!Array.isArray(answer.toolkits)) {
      continue;
    }
    for (const item of answer.toolkits) {
      const { slug, status } = (item ?? {}) as {
        slug?: unknown;
        status?: unknown;
      };
      if (typeof slug === "string" && typeof status === "string") {
        if (STATUSES.has(status)) {
          statuses.set(slug.toLowerCase(), status as ConnectionStatus);
        }
      }
    }
  }
  return statuses;
}

export interface LiveConnections {
  /** Null until the first read succeeds. */
  statuses: LiveStatuses | null;
  /** A read is in flight. */
  checking: boolean;
  /** The latest read failed. */
  failed: boolean;
  /** Read again now. */
  refresh: () => void;
}

export function useLiveConnections(
  slugs: readonly string[],
  { enabled = true }: { enabled?: boolean } = {},
): LiveConnections {
  const [statuses, setStatuses] = useState<LiveStatuses | null>(null);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the latest read may set the statuses (responses can cross).
  const latest = useRef(0);
  const key = [...new Set(slugs.map((slug) => slug.toLowerCase()))]
    .filter(Boolean)
    .sort()
    .join(",");

  async function load(slugKey: string, on: boolean) {
    if (!(on && slugKey && navigator.onLine)) {
      return;
    }
    const request = ++latest.current;
    setChecking(true);
    // No try/finally: the React Compiler cannot compile it yet, and this
    // hook's result is read by every answer on screen.
    const next = await readStatuses(slugKey.split(",")).catch(() => null);
    if (request !== latest.current) {
      return;
    }
    if (next) {
      setStatuses(next);
      setFailed(false);
    } else {
      setFailed(true);
    }
    setChecking(false);
  }
  const read = useEffectEvent((slugKey: string, on: boolean) => {
    load(slugKey, on);
  });

  useEffect(() => {
    if (!(enabled && key)) {
      // Nothing to read (most messages hold no card): nothing to listen for.
      return;
    }
    read(key, enabled);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        read(key, enabled);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const stop = listenForConnectionChanges(() => read(key, enabled));
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      stop();
    };
  }, [key, enabled]);

  return {
    statuses,
    checking,
    failed,
    refresh: () => {
      load(key, enabled);
    },
  };
}
