"use client";

import { ThumbsDownIcon, ThumbsUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { ChatMessageAction } from "@/components/ui/chat-message-actions";
import type {
  MessageFeedbackRating,
  MessageFeedbackValue,
} from "@/lib/feedback/types";

/*
 * Thumbs up and down in an answer's footer. With `onRate` they are toggle
 * buttons (`aria-pressed` on the chosen one; pressing it again clears the
 * rating). Without it, a rating shows as a quiet read-only mark and no
 * rating shows nothing (an admin's read-only view of someone's chat).
 */

export interface MessageFeedbackProps {
  /** The rating in force (null: none). */
  value: MessageFeedbackValue | null;
  /** Rate, switch, or clear (`null`). Absent: read-only. */
  onRate?: (rating: MessageFeedbackRating | null) => void;
}

const RATINGS = [
  { rating: "up", label: "good", Icon: ThumbsUpIcon },
  { rating: "down", label: "bad", Icon: ThumbsDownIcon },
] as const;

export function MessageFeedback({ value, onRate }: MessageFeedbackProps) {
  const t = useTranslations("chat.feedback");
  if (!onRate) {
    return value ? <FeedbackMark rating={value.rating} /> : null;
  }
  return (
    <>
      {RATINGS.map(({ rating, label, Icon }) => {
        const pressed = value?.rating === rating;
        return (
          <ChatMessageAction
            key={rating}
            aria-label={t(label)}
            aria-pressed={pressed}
            data-rating={rating}
            onClick={() => onRate(pressed ? null : rating)}
          >
            <Icon />
          </ChatMessageAction>
        );
      })}
    </>
  );
}

function FeedbackMark({ rating }: { rating: MessageFeedbackRating }) {
  const t = useTranslations("chat.feedback");
  const { Icon } = rating === "up" ? RATINGS[0] : RATINGS[1];
  return (
    <span
      role="img"
      aria-label={rating === "up" ? t("ratedGood") : t("ratedBad")}
      data-slot="message-feedback-mark"
      data-rating={rating}
      className="flex size-9 items-center justify-center text-muted-foreground md:size-8"
    >
      <Icon aria-hidden="true" className="size-4 fill-current" />
    </span>
  );
}
