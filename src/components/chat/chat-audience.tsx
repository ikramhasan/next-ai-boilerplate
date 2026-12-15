"use client";

import { createContext, type ReactNode, use } from "react";
import type { ChatAudience } from "./tool-presentation";

/*
 * Who reads the messages below: the chat's owner (the default, the chat
 * page) or a viewer of a shared chat (`/share/<id>`). For a viewer the
 * message parts are read-only (no answer forms, no approve buttons: a
 * pending request reads "Waiting for …") and tools speak in their `shared`
 * wording (`tool-presentation.ts`).
 */

const ChatAudienceContext = createContext<ChatAudience>("owner");

export function ChatAudienceProvider({
  audience,
  children,
}: {
  audience: ChatAudience;
  children: ReactNode;
}) {
  return <ChatAudienceContext value={audience}>{children}</ChatAudienceContext>;
}

export function useChatAudience(): ChatAudience {
  return use(ChatAudienceContext);
}
