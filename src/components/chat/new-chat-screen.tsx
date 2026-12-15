"use client";

import type { Effort, ModelId } from "@/lib/ai/models";
import { useChatApp } from "./chat-app-provider";
import { ChatScreen } from "./chat-screen";

/**
 * A fresh conversation. Each "New chat" (button, shortcut, menu) gives it a
 * new key, so it starts empty even when this page was kept alive after its
 * last chat moved to /chat/<id>.
 */
export function NewChatScreen({
  model,
  effort,
  userName,
  showUsage,
  dictation,
}: {
  model: ModelId;
  effort: Effort;
  userName?: string;
  /** The viewer is an admin (see `ChatScreenProps`). */
  showUsage: boolean;
  dictation?: boolean;
}) {
  const { newChatKey } = useChatApp();
  return (
    <ChatScreen
      key={newChatKey}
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
    />
  );
}

const EMPTY: never[] = [];
const NO_BRANCHES = {};
