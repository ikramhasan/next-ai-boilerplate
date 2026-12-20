"use client";

import type { Effort, ModelId } from "@/lib/ai/models";
import type { PermissionModeSeed } from "@/lib/chat-ui/permission-mode-store";
import { ChatScreen } from "./chat-screen";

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
  onStarted,
}: {
  model: ModelId;
  effort: Effort;
  userName?: string;
  /** The viewer is an admin (see `ChatScreenProps`). */
  showUsage: boolean;
  dictation?: boolean;
  /** The account's permission mode (see `ChatScreenProps`). */
  permissionMode: PermissionModeSeed | null;
  onStarted?: (chatId: string) => void;
}) {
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
      onStarted={onStarted}
    />
  );
}

const EMPTY: never[] = [];
const NO_BRANCHES = {};
