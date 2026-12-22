"use client";

import { createContext, type ReactNode, use } from "react";

/*
 * Whether we are inside the admin shell. Kept apart from the shell itself:
 * page skeletons import this, and everything a page imports is sent with
 * the page, to anyone who opens its URL. This module has no words in it.
 */

const InAdminShell = createContext(false);

export function AdminShellMarker({ children }: { children: ReactNode }) {
  return <InAdminShell value={true}>{children}</InAdminShell>;
}

/**
 * A page's loading skeleton, drawn only inside the admin shell. A page's
 * <Suspense> fallback renders before its own `requireAdmin` answers, so
 * for anyone else (no shell around it) this draws nothing and they see
 * exactly what an unknown URL shows.
 */
export function AdminFallback({ children }: { children: ReactNode }) {
  return use(InAdminShell) ? children : null;
}

/** Inside the admin shell (the area is open to this session)? */
export function useInAdminShell(): boolean {
  return use(InAdminShell);
}
