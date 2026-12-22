"use client";

import {
  CircleSlashIcon,
  PauseIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ChatAudienceProvider } from "@/components/chat/chat-audience";
import {
  AssistantParts,
  textOf,
  UserMessage,
} from "@/components/chat/message-body";
import { MessageSourcesAction } from "@/components/chat/message-sources";
import { sourcesOf } from "@/components/chat/sources";
import {
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  ChatNotice,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import {
  Message,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";
import { cutShortOf } from "@/lib/ai/chat/types";
import type { SharedChatMessage } from "@/lib/sharing/types";

/*
 * A shared chat's messages, read-only: the owner's message body
 * (`message-body.tsx`) with `readOnly` (no answer forms or approve buttons,
 * waiting states in "the user" wording) in the `shared` audience (tools in
 * their viewer wording), and a footer with Copy and the answer's sources
 * only. No usage, credits, model names, ratings, run details, regenerate,
 * branches or composer: the messages carry none of that (`sharedMessage`),
 * and this renderer has no place for it.
 */

/** What the snapshot says about an answer that did not end normally. */
function notice(metadata: SharedChatMessage["metadata"]) {
  const cutShort = cutShortOf(metadata);
  if (cutShort) {
    return { icon: <PauseIcon />, text: cutShort } as const;
  }
  switch (metadata?.status) {
    case "stopped":
      return { icon: <SquareIcon />, text: "stopped" } as const;
    case "failed":
      return { icon: <TriangleAlertIcon />, text: "failed" } as const;
    case "refused":
      return { icon: <CircleSlashIcon />, text: "refused" } as const;
    case "streaming":
      return { icon: <SquareIcon />, text: "streaming" } as const;
    default:
      return null;
  }
}

function SharedAssistantMessage({
  message,
  isLast,
}: {
  message: SharedChatMessage;
  isLast: boolean;
}) {
  const t = useTranslations("sharing.page.notices");
  const status = message.metadata?.status;
  const text = textOf(message);
  const sources = sourcesOf(message.parts);
  const said = notice(message.metadata);
  return (
    <Message data-role="assistant" data-status={status ?? "completed"}>
      <MessageContent>
        <AssistantParts
          message={message}
          streaming={false}
          isLast={isLast}
          readOnly
        />
        {said ? (
          <ChatNotice data-notice={said.text}>
            <ChatNoticeIcon>{said.icon}</ChatNoticeIcon>
            <ChatNoticeText>{t(said.text)}</ChatNoticeText>
          </ChatNotice>
        ) : null}
        {text || sources.length > 0 ? (
          <MessageFooter className="min-h-8">
            <ChatMessageActions className="flex-wrap">
              {text ? <ChatMessageCopyAction value={text} /> : null}
              <MessageSourcesAction sources={sources} />
            </ChatMessageActions>
          </MessageFooter>
        ) : null}
      </MessageContent>
    </Message>
  );
}

export function SharedChatConversation({
  messages,
}: {
  messages: readonly SharedChatMessage[];
}) {
  const t = useTranslations("sharing.page");
  return (
    <ChatAudienceProvider audience="shared">
      <ol aria-label={t("conversation")} className="flex flex-col gap-6">
        {messages.map((message, index) => (
          <li key={message.id} className="min-w-0">
            {message.role === "user" ? (
              <UserMessage message={message} />
            ) : (
              <SharedAssistantMessage
                message={message}
                isLast={index === messages.length - 1}
              />
            )}
          </li>
        ))}
      </ol>
    </ChatAudienceProvider>
  );
}
