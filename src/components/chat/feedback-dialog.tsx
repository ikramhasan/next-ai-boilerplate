"use client";

import { ThumbsDownIcon, ThumbsUpIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, type RefObject, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { intlLocale } from "@/i18n/config";
import {
  MAX_FEEDBACK_COMMENT_CHARS,
  type MessageFeedbackRating,
} from "@/lib/feedback/types";

/*
 * The optional note after a thumbs up or down. The rating is already saved
 * when it opens; closing it any way (Skip, Esc, the backdrop, ×) keeps the
 * rating. Send waits for `onSend`: the dialog closes when it resolves true
 * and stays open with the text when it resolves false.
 */

export interface FeedbackDialogProps {
  open: boolean;
  rating: MessageFeedbackRating;
  onOpenChange: (open: boolean) => void;
  /** Save the note; true when saved (the dialog then closes). */
  onSend: (comment: string) => Promise<boolean>;
  /** Text the field starts with (each time it opens). */
  initialComment?: string;
}

const COPY = {
  up: { title: "titleUp", placeholder: "placeholderUp" },
  down: { title: "titleDown", placeholder: "placeholderDown" },
} as const;

/** The counter shows once a note gets near the limit. */
const COUNTER_FROM = MAX_FEEDBACK_COMMENT_CHARS - 300;

export function FeedbackDialog({
  open,
  rating,
  onOpenChange,
  onSend,
  initialComment,
}: FeedbackDialogProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="feedback-dialog"
        className="sm:max-w-[440px]"
        // A phone's keyboard would cover half the screen for a note that is
        // optional: there, focus the dialog's first control instead.
        initialFocus={() =>
          window.matchMedia("(pointer: coarse)").matches
            ? true
            : textareaRef.current
        }
      >
        <FeedbackForm
          rating={rating}
          textareaRef={textareaRef}
          initialComment={initialComment}
          onSend={onSend}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted per opening, so the text starts over each time. */
function FeedbackForm({
  rating,
  textareaRef,
  initialComment,
  onSend,
  onDone,
}: {
  rating: MessageFeedbackRating;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  initialComment?: string;
  onSend: (comment: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const t = useTranslations("chat.feedback.dialog");
  const format = new Intl.NumberFormat(intlLocale(useLocale()));
  const id = useId();
  const [comment, setComment] = useState(initialComment ?? "");
  const [pending, setPending] = useState(false);
  const copy = COPY[rating];
  const Icon = rating === "up" ? ThumbsUpIcon : ThumbsDownIcon;
  const empty = comment.trim() === "";

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (empty || pending) {
      return;
    }
    setPending(true);
    const saved = await onSend(comment).catch(() => false);
    setPending(false);
    if (saved) {
      onDone();
    }
  }

  return (
    <form onSubmit={submit} className="contents" noValidate>
      <DialogHeader>
        <DialogIcon>
          <Icon />
        </DialogIcon>
        <DialogTitle className="text-balance">{t(copy.title)}</DialogTitle>
        <DialogDescription className="text-pretty">
          {t("description")}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <label htmlFor={`${id}-note`} className="sr-only">
          {t("noteLabel")}
        </label>
        <Textarea
          ref={textareaRef}
          id={`${id}-note`}
          name="comment"
          rows={4}
          maxLength={MAX_FEEDBACK_COMMENT_CHARS}
          value={comment}
          disabled={pending}
          placeholder={t(copy.placeholder)}
          aria-describedby={`${id}-count`}
          className="field-sizing-content max-h-[min(40dvh,16rem)] min-h-24 resize-none [overflow-wrap:anywhere]"
          onChange={(event) => setComment(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              (event.metaKey || event.ctrlKey) &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <p
          id={`${id}-count`}
          className="mt-1.5 min-h-4 text-end text-xs text-muted-foreground tabular-nums"
        >
          {comment.length >= COUNTER_FROM
            ? t("counter", {
                count: format.format(comment.length),
                max: format.format(MAX_FEEDBACK_COMMENT_CHARS),
              })
            : null}
        </p>
      </DialogBody>
      <DialogFooter className="-mt-2">
        <DialogClose
          render={<Button variant="tertiary" />}
          disabled={pending}
          className="max-sm:flex-1"
        >
          {t("skip")}
        </DialogClose>
        <Button
          type="submit"
          disabled={empty || pending}
          aria-busy={pending || undefined}
          className="max-sm:flex-1"
        >
          {t("send")}
        </Button>
      </DialogFooter>
    </form>
  );
}
