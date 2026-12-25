"use client";

import { createContext, use } from "react";

/*
 * The app shell's dialogs, for anything inside the shell that opens one
 * (the conversation list's rows, the account menu). Provided by `AppShell`.
 */

export interface ShellActions {
  openSearch: () => void;
  openArchived: () => void;
  openShortcuts: () => void;
  /** The share dialog for one of the user's chats. */
  openShare: (chatId: string) => void;
  /** What happened behind one of the user's chats (admins). */
  openRunDetails: (chatId: string) => void;
}

export const ShellContext = createContext<ShellActions>({
  openSearch: () => undefined,
  openArchived: () => undefined,
  openShortcuts: () => undefined,
  openShare: () => undefined,
  openRunDetails: () => undefined,
});

export function useShell(): ShellActions {
  return use(ShellContext);
}
