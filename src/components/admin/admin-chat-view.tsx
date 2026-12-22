"use client";

import {
  EyeIcon,
  PenLineIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { fetchAdmin } from "@/components/admin/fetch-admin";
import {
  AssistantMessage,
  type AssistantMessageProps,
} from "@/components/chat/chat-message";
import { UserMessage } from "@/components/chat/message-body";
import {
  type AttachmentSource,
  AttachmentSourceProvider,
} from "@/components/chat/message-parts";
import {
  ChatNotice,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import type { RunData } from "@/components/ui/run-inspector";
import { adminChatViewToParams } from "@/lib/admin/filters";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { BranchInfo } from "@/lib/chat-ui/chat-snapshot";
import type { ChatFeedback, MessageFeedbackValue } from "@/lib/feedback/types";
import { useAdminUrl } from "./use-admin-url";

/*
 * An admin's read-only view of a user's chat (`getAdminChat`): the
 * conversation as its owner sees it, drawn with the chat's own message
 * components, with nothing that acts: no composer, no regenerate, no
 * approving or answering (no handlers, and no message is the "last" one
 * that could still be answered). A snapshot: an answer being written is
 * shown as stored, with a note. Switching versions sets `?message=` (the
 * branch through that message), which also scrolls to that message and
 * marks it briefly; the owner's selected version is never changed.
 * Attachments and run details load from the admin routes, which record
 * the view like the page did. The owner's ratings show as the footer's
 * read-only mark; a note they wrote with one sits under that answer.
 */

export interface AdminChatTranscriptData {
  messages: readonly ChatUIMessage[];
  branches: Readonly<Record<string, BranchInfo>>;
  /** `?message=`: scrolled to and marked. */
  focusMessageId: string | null;
  /** The answer being written when the page was read. */
  writingMessageId: string | null;
  /** The owner's ratings of answers, by message id (all versions). */
  feedback?: Readonly<ChatFeedback>;
}

/** How long a deep-linked message stays marked. */
const MARK_MS = 2400;

/** The owner's note with their rating of an answer (quoted, never edited). */
function AdminFeedbackNote({
  value,
}: {
  value: MessageFeedbackValue & { comment: string };
}) {
  const t = useTranslations("admin.chatView");
  const Icon = value.rating === "up" ? ThumbsUpIcon : ThumbsDownIcon;
  return (
    <figure
      data-slot="admin-feedback-note"
      data-rating={value.rating}
      className="mt-3 flex items-start gap-3 rounded-2xl bg-surface-secondary px-4 py-3 text-sm"
    >
      <Icon
        aria-hidden
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <figcaption className="text-muted-foreground text-xs">
          {t("noteCaption", { rating: value.rating })}
        </figcaption>
        <blockquote className="whitespace-pre-wrap text-pretty text-foreground [overflow-wrap:anywhere]">
          {value.comment}
        </blockquote>
      </div>
    </figure>
  );
}

/** The quiet statement at the top: what this is, and that it was recorded. */
export function AdminChatReadOnlyNote({ owner }: { owner: string }) {
  const t = useTranslations("admin.chatView");
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-2xl bg-surface-secondary px-4 py-3 text-muted-foreground text-sm"
    >
      <EyeIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <p className="min-w-0 text-pretty">
        {t.rich("readOnly", {
          owner,
          name: (chunks) => (
            <span className="font-medium text-foreground [overflow-wrap:anywhere]">
              {chunks}
            </span>
          ),
        })}
      </p>
    </div>
  );
}

/** An answer as its owner sees it, with their rating and note. */
function AdminAnswer({
  message,
  isLast,
  rated,
  branch,
  loadTrace,
}: {
  message: ChatUIMessage;
  isLast: boolean;
  rated: MessageFeedbackValue | null;
  branch?: AssistantMessageProps["branch"];
  loadTrace?: () => Promise<RunData | null>;
}) {
  return (
    <>
      <AssistantMessage
        message={message}
        streaming={false}
        // The latest turn, so a question or approval still waiting says
        // so; `readOnly` and the missing handlers keep it from being
        // answered, retried or regenerated.
        isLast={isLast}
        readOnly
        feedback={{ value: rated }}
        branch={branch}
        loadTrace={loadTrace}
      />
      {rated?.comment ? (
        <AdminFeedbackNote
          value={{ rating: rated.rating, comment: rated.comment }}
        />
      ) : null}
    </>
  );
}

export function AdminChatTranscript({
  data,
  onBranchChange,
  pendingMessageId = null,
  loadTrace,
  attachmentSource,
}: {
  data: AdminChatTranscriptData;
  /** Show the version `siblingId` of `messageId` (sets `?message=`). */
  onBranchChange?: (siblingId: string, messageId: string) => void;
  /** The message whose version switch is loading. */
  pendingMessageId?: string | null;
  loadTrace?: (messageId: string) => Promise<RunData | null>;
  attachmentSource?: AttachmentSource;
}) {
  const t = useTranslations("admin.chatView");
  const [marked, setMarked] = useState<string | null>(null);
  const focus = data.focusMessageId;

  useEffect(() => {
    if (!focus) {
      return;
    }
    // Instant: the page has only just appeared (or the version switched
    // under the pointer); a smooth scroll would only delay reading.
    document
      .getElementById(`message-${focus}`)
      ?.scrollIntoView({ block: "center" });
    setMarked(focus);
    const timer = window.setTimeout(() => setMarked(null), MARK_MS);
    return () => window.clearTimeout(timer);
  }, [focus]);

  if (data.messages.length === 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary">
        <EmptyHeader>
          <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("emptyDescription")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const transcript = (
    <ol aria-label={t("conversation")} className="flex flex-col gap-6">
      {data.messages.map((message, position) => {
        const info = data.branches[message.id];
        const writing = message.id === data.writingMessageId;
        return (
          <li
            key={message.id}
            id={`message-${message.id}`}
            data-marked={marked === message.id || undefined}
            className="-mx-3 scroll-mt-20 rounded-3xl px-3 py-2 transition-[background-color] duration-700 ease-out data-marked:bg-primary-soft/60 data-marked:duration-200 motion-reduce:transition-none"
          >
            {message.role === "user" ? (
              <UserMessage message={message} />
            ) : (
              <AdminAnswer
                message={message}
                isLast={position === data.messages.length - 1}
                rated={data.feedback?.[message.id] ?? null}
                branch={
                  info && onBranchChange
                    ? {
                        index: info.index,
                        count: info.count,
                        pending: pendingMessageId === message.id,
                        onIndexChange: (next) => {
                          const sibling = info.siblingIds[next];
                          if (sibling) {
                            onBranchChange(sibling, message.id);
                          }
                        },
                      }
                    : undefined
                }
                loadTrace={loadTrace ? () => loadTrace(message.id) : undefined}
              />
            )}
            {writing ? (
              <ChatNotice className="mt-2" data-notice="still-writing">
                <ChatNoticeIcon>
                  <PenLineIcon />
                </ChatNoticeIcon>
                <ChatNoticeText>{t("stillWriting")}</ChatNoticeText>
              </ChatNotice>
            ) : null}
          </li>
        );
      })}
    </ol>
  );

  return attachmentSource ? (
    <AttachmentSourceProvider source={attachmentSource}>
      {transcript}
    </AttachmentSourceProvider>
  ) : (
    transcript
  );
}

const VIEW_KEYS = ["message"] as const;

/** The transcript wired to the URL and the admin routes of this chat. */
export function AdminChatTranscriptContainer({
  userId,
  chatId,
  data,
}: {
  userId: string;
  chatId: string;
  data: AdminChatTranscriptData;
}) {
  const { pending, navigate } = useAdminUrl(VIEW_KEYS);
  const [switching, setSwitching] = useState<string | null>(null);
  const base = `/api/admin/users/${encodeURIComponent(userId)}/chats/${encodeURIComponent(chatId)}`;
  return (
    <AdminChatTranscript
      data={data}
      pendingMessageId={pending ? switching : null}
      onBranchChange={(siblingId, messageId) => {
        setSwitching(messageId);
        navigate(adminChatViewToParams({ message: siblingId }));
      }}
      loadTrace={async (messageId) => {
        const response = await fetchAdmin(
          `${base}/messages/${encodeURIComponent(messageId)}/trace`,
        );
        return response?.ok ? ((await response.json()) as RunData) : null;
      }}
      attachmentSource={(attachmentId) =>
        `${base}/attachments/${encodeURIComponent(attachmentId)}`
      }
    />
  );
}
