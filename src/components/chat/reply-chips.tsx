"use client";

import { ReplyIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export interface ReplyChip {
  id: string;
  text: string;
}

export interface ReplyChipsProps {
  replies: readonly ReplyChip[];
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  /** The reply under the pointer or in focus: its passage lights up. */
  onPoint: (id: string | null) => void;
}

/** The replies that wait in the composer, each by its text. */
export function ReplyChips({
  replies,
  onOpen,
  onRemove,
  onPoint,
}: ReplyChipsProps) {
  const t = useTranslations("chat.reply");
  if (replies.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t("list")}
      data-slot="reply-chips"
      className="flex max-h-28 flex-wrap gap-1.5 scrollbar-thin overflow-y-auto px-3 pt-3"
    >
      {replies.map((reply) => (
        <li
          key={reply.id}
          className="flex h-9 max-w-full min-w-0 items-center rounded-full bg-fill pe-1 text-sm md:h-8"
          onPointerEnter={() => onPoint(reply.id)}
          onPointerLeave={() => onPoint(null)}
        >
          <button
            type="button"
            className="flex h-full max-w-64 min-w-0 cursor-pointer items-center gap-1.5 rounded-full ps-3 pe-1.5 no-highlight outline-none focus-visible:focus-ring"
            onClick={() => onOpen(reply.id)}
            onFocus={() => onPoint(reply.id)}
            onBlur={() => onPoint(null)}
          >
            <ReplyIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span dir="auto" className="truncate">
              {reply.text}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("remove", { text: reply.text })}
            className="size-7 text-muted-foreground hover:text-foreground md:size-6"
            onClick={() => onRemove(reply.id)}
          >
            <XIcon />
          </Button>
        </li>
      ))}
    </ul>
  );
}
