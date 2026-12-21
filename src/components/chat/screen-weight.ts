"use client";

import { createContext } from "react";

/**
 * Tells the chat area how many messages a chat's screen has mounted (its
 * message window, `message-window.ts`): what keeping the screen hidden
 * costs (`KEEP_LIMITS` in `chat-area.tsx`). Null outside the chat area.
 */
export const ScreenWeightContext = createContext<
  ((chatId: string, mounted: number) => void) | null
>(null);
