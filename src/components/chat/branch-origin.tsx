"use client";

import { GitBranchIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  ChatNotice,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import { Link } from "@/i18n/navigation";
import { FOCUS_MESSAGE_PARAM } from "@/lib/chat-ui/focus-message";

/** The chat a branch came from, and how to go back to it. */
export interface BranchOriginValue {
  chatId: string;
  /** The answer it was branched off at. */
  messageId: string;
  title: string;
  onOpen: (search: string) => void;
}

/**
 * The line where a branched chat's own messages begin, linking to the
 * answer it was branched off at. `null`: that chat was deleted; undefined:
 * nothing to show here.
 */
export function BranchOrigin({
  origin,
}: {
  origin: BranchOriginValue | null | undefined;
}) {
  const t = useTranslations("chat.branch");
  if (origin === undefined) {
    return null;
  }
  const search = origin ? `?${FOCUS_MESSAGE_PARAM}=${origin.messageId}` : "";
  return (
    <ChatNotice
      align="center"
      role="note"
      data-notice="branched"
      className="pt-4"
    >
      <ChatNoticeIcon>
        <GitBranchIcon />
      </ChatNoticeIcon>
      {/* One line, whatever the word order: only the title gives way. */}
      <ChatNoticeText className="flex whitespace-pre">
        {origin
          ? t.rich("from", {
              title: origin.title,
              chat: (title) => (
                <Link
                  href={`/chat/${origin.chatId}${search}`}
                  prefetch={false}
                  className="min-w-0 truncate rounded-sm font-medium text-foreground/86 underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:focus-ring"
                  onClick={(event) => {
                    // A new tab or window stays the browser's business.
                    if (
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return;
                    }
                    event.preventDefault();
                    origin.onOpen(search);
                  }}
                >
                  {title}
                </Link>
              ),
            })
          : t("fromDeleted")}
      </ChatNoticeText>
    </ChatNotice>
  );
}
