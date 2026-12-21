"use client";

import { createContext, use } from "react";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import { ChatScreen } from "./chat-screen";

/**
 * Set by the chat area around each of its screens: a new chat's screen
 * reports its chat's id when the first message is sent, so the area keeps
 * that screen for the chat (`ChatArea`). A server-rendered new chat has no
 * other way to say it (a server render passes no functions).
 */
export const ScreenStartedContext = createContext<
  ((chatId: string) => void) | null
>(null);

/**
 * A fresh conversation. The chat area keys it by each "New chat" (button,
 * shortcut, menu), so it starts empty even when its last chat moved to
 * /chat/<id>.
 */
export function NewChatScreen({
  model,
  effort,
  userName,
  showUsage,
  dictation,
  permissionMode,
}: {
  model: ModelId;
  effort: Effort;
  userName?: string;
  /** The viewer is an admin (see `ChatScreenProps`). */
  showUsage: boolean;
  dictation?: boolean;
  /** The account's permission mode (see `ChatScreenProps`). */
  permissionMode: PermissionModeSeed | null;
}) {
  const started = use(ScreenStartedContext);
  return (
    <ChatScreen
      chatId={null}
      initialMessages={EMPTY}
      activeRunId={null}
      model={model}
      effort={effort}
      title={null}
      unread={false}
      branches={NO_BRANCHES}
      userName={userName}
      showUsage={showUsage}
      dictation={dictation}
      permissionMode={permissionMode}
      onStarted={started ?? undefined}
    />
  );
}

const EMPTY: never[] = [];
const NO_BRANCHES = {};
