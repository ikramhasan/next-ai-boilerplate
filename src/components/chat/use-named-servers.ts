"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { listenForConnectionChanges } from "@/lib/connections/broadcast";
import type { NamedServer } from "@/lib/mcp/types";

/*
 * The user's servers an answer names, as they are now: which address a call
 * goes to, and whether one still wants the user to sign in. Read when shown,
 * when the tab gets the focus back, and when another tab says one changed.
 */
export function useNamedServers(
  names: readonly string[],
  /** Also which version of this tool each has now. */
  tool: string | null = null,
): readonly NamedServer[] {
  const [servers, setServers] = useState<readonly NamedServer[]>([]);
  const key = JSON.stringify([...new Set(names)].sort());
  const read = useEffectEvent(() => {
    const query = new URLSearchParams(
      (JSON.parse(key) as string[]).map((name) => ["name", name]),
    );
    if (tool) {
      query.set("tool", tool);
    }
    fetch(`/api/mcp/servers?${query}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as { servers?: unknown };
        if (response.ok && Array.isArray(body.servers)) {
          setServers(body.servers as NamedServer[]);
        }
      })
      .catch(() => undefined);
  });
  useEffect(() => {
    if (key === "[]") {
      return;
    }
    read();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        read();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    const stop = listenForConnectionChanges(() => read());
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      stop();
    };
  }, [key]);
  return key === "[]" ? [] : servers;
}
