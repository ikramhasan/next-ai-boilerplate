"use client";

import { useTransition } from "react";
import type { AppHref } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  type ConnectionsListState,
  connectionsHref,
} from "@/lib/connections/filters";

/*
 * The catalogue's state lives in the URL (shareable; Back and Forward
 * work). This builds the URL for a state and navigates to it inside a
 * transition, so the current cards stay on screen (dimmed through
 * `pending`) until the next ones are ready. Any navigation drops a connect
 * notice (`?notice=`): it was about the click that came before.
 */
export function useConnectionsUrl() {
  const router = useAppRouter();
  const [pending, start] = useTransition();

  function hrefFor(state: ConnectionsListState): AppHref {
    return connectionsHref(state);
  }

  function navigate(
    state: ConnectionsListState,
    { replace = false }: { replace?: boolean } = {},
  ) {
    const href = hrefFor(state);
    start(() => {
      if (replace) {
        router.replace(href, { scroll: false });
      } else {
        router.push(href, { scroll: false });
      }
    });
  }

  function refresh() {
    start(() => router.refresh());
  }

  return { pending, hrefFor, navigate, refresh };
}
