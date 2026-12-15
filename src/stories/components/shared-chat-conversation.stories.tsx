import { SharedChatConversation } from "@/components/share/shared-chat-conversation";
import type { StoryFile } from "@/components/storyboard/types";
import {
  SHARED_CONNECTIONS,
  SHARED_LONG,
  SHARED_STOPPED,
  SHARED_TOOLS,
  SHARED_WAITING_ANSWER,
  SHARED_WAITING_APPROVAL,
  SHARED_WAITING_PERMISSION,
  SHARED_WEB,
} from "@/stories/fixtures/shared-chat-fixtures";

export const stories: StoryFile = {
  description:
    "A shared chat's messages, read-only: the chat's own message body in the viewer's wording, Copy only, and requests the owner never answered as a quiet waiting state.",
  layout: "padded",
  stories: [
    {
      name: "Tools, settled",
      render: () => <SharedChatConversation messages={SHARED_TOOLS.messages} />,
    },
    {
      name: "Web search",
      render: () => <SharedChatConversation messages={SHARED_WEB.messages} />,
    },
    {
      name: "Connections",
      render: () => (
        <SharedChatConversation messages={SHARED_CONNECTIONS.messages} />
      ),
    },
    {
      name: "Waiting for approval",
      render: () => (
        <SharedChatConversation messages={SHARED_WAITING_APPROVAL.messages} />
      ),
    },
    {
      name: "Waiting for permission",
      render: () => (
        <SharedChatConversation messages={SHARED_WAITING_PERMISSION.messages} />
      ),
    },
    {
      name: "Waiting for an answer",
      render: () => (
        <SharedChatConversation messages={SHARED_WAITING_ANSWER.messages} />
      ),
    },
    {
      name: "Attachments",
      render: () => <SharedChatConversation messages={SHARED_LONG.messages} />,
    },
    {
      name: "Stopped and failed",
      render: () => (
        <SharedChatConversation messages={SHARED_STOPPED.messages} />
      ),
    },
  ],
};
