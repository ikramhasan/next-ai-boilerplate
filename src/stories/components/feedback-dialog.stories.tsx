import { ThumbsDownIcon, ThumbsUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { FeedbackDialog } from "@/components/chat/feedback-dialog";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  MAX_FEEDBACK_COMMENT_CHARS,
  type MessageFeedbackRating,
} from "@/lib/feedback/types";

/** A long note in several scripts, cut at the column's limit. */
const WORST_CASE_NOTE = [
  "The answer mixed up the 2023 and 2024 figures and quoted https://example.com/reports/annual/2024/q4/consolidated-statements-final-v2-revised.pdf#page=117 as the source.",
  "Aleksandra Wiśniewska-Kowalczyk said the same. 数字が間違っています。Ответ неполный. الإجابة غير صحيحة. 🙃👍🏽",
  "Supercalifragilisticexpialidociousnessandthensomemorewithoutanyspaces.",
]
  .join("\n\n")
  .repeat(12)
  .slice(0, MAX_FEEDBACK_COMMENT_CHARS);

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function Demo({
  rating,
  initialComment,
  fails = false,
}: {
  rating: MessageFeedbackRating;
  initialComment?: string;
  fails?: boolean;
}) {
  const t = useTranslations("chat.feedback");
  const [open, setOpen] = useState(false);
  const Icon = rating === "up" ? ThumbsUpIcon : ThumbsDownIcon;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Icon />
        {rating === "up" ? t("good") : t("bad")}
      </Button>
      <FeedbackDialog
        open={open}
        rating={rating}
        onOpenChange={setOpen}
        initialComment={initialComment}
        onSend={async () => {
          await wait(600);
          if (fails) {
            toast.add({
              title: t("toasts.noteFailed"),
              description: t("toasts.offline"),
              type: "error",
            });
            return false;
          }
          toast.add({ title: t("toasts.thanks"), type: "success" });
          return true;
        }}
      />
    </>
  );
}

export const stories: StoryFile = {
  description:
    "The optional note after a thumbs up or down on an answer. The rating is already saved when it opens; Skip, Esc, the backdrop or × keep it. Send waits for the save, then closes with a thanks. ⌘/Ctrl+Enter sends.",
  stories: [
    { name: "Liked", render: () => <Demo rating="up" /> },
    { name: "Disliked", render: () => <Demo rating="down" /> },
    {
      name: "Worst case",
      description:
        "A note at the 2,000-character limit: an unbreakable URL and word, Polish, Japanese, Russian, Arabic and emoji. The counter shows near the limit; the field scrolls.",
      render: () => <Demo rating="down" initialComment={WORST_CASE_NOTE} />,
    },
    {
      name: "Send fails",
      description: "The note stays in the field and the dialog stays open.",
      render: () => (
        <Demo rating="up" initialComment="Clear and short." fails />
      ),
    },
  ],
};
