import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "@/components/ui/toast";
import {
  rateMessageAction,
  setFeedbackCommentAction,
} from "@/lib/feedback/actions";
import {
  type ChatFeedback,
  type MessageFeedbackRating,
  type MessageFeedbackValue,
  nextFeedbackValue,
} from "@/lib/feedback/types";
import type { FeedbackDialogProps } from "./feedback-dialog";

/*
 * Ratings of a conversation's answers, wired to the server.
 *
 * - The page's ratings are the base; every click is a local override shown
 *   at once, so the screen's own re-syncs (which carry no ratings) never
 *   undo it.
 * - A rating opens the note dialog without waiting for the save. A failed
 *   save puts back the last rating the server confirmed, closes the dialog
 *   and says so.
 * - Saves of one message run one after another (a note always lands after
 *   its rating). The footer shows as soon as the answer's stream ends, a
 *   moment before the server saves the message as finished (longer after a
 *   crash, until the run is replayed): the server answers `pending` and the
 *   save is retried quietly until it lands.
 */

/** `offline` and `notSavedYet` are put into words by the hook. */
type SaveResult =
  | { ok: true; value: MessageFeedbackValue | null }
  | { ok: false; error: string }
  | { ok: false; reason: "offline" | "notSavedYet" };

const PENDING_GIVE_UP_MS = 90_000;
const RETRY_MAX_MS = 5_000;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function saveRating(
  messageId: string,
  rating: MessageFeedbackRating | null,
): Promise<SaveResult> {
  const deadline = Date.now() + PENDING_GIVE_UP_MS;
  for (let attempt = 0; ; attempt++) {
    const result = await rateMessageAction({ messageId, rating }).catch(
      () => null,
    );
    if (!result) {
      return { ok: false, reason: "offline" };
    }
    if (!result.ok) {
      return { ok: false, error: result.error };
    }
    if (result.data.state === "saved") {
      return { ok: true, value: result.data.value };
    }
    if (Date.now() > deadline) {
      return { ok: false, reason: "notSavedYet" };
    }
    await sleep(Math.min(250 * 2 ** attempt, RETRY_MAX_MS));
  }
}

const NO_FEEDBACK: ChatFeedback = {};

/**
 * `initial`: the page's ratings. `enabled`: the chat exists on the server
 * (a new chat until its first answer has nothing to rate).
 */
export function useMessageFeedback(
  initial: ChatFeedback = NO_FEEDBACK,
  enabled = true,
) {
  const t = useTranslations("chat.feedback.toasts");
  const [overrides, setOverrides] = useState<
    Record<string, MessageFeedbackValue | null>
  >({});
  const [dialog, setDialog] = useState<{
    messageId: string;
    rating: MessageFeedbackRating;
    open: boolean;
  } | null>(null);
  const [track] = useState(() => ({
    /** Each message's saves, in order. */
    queues: new Map<string, Promise<unknown>>(),
    /** Each message's latest click. */
    clicks: new Map<string, number>(),
    /** What the server last confirmed (else the page's value). */
    confirmed: new Map<string, MessageFeedbackValue | null>(),
  }));

  const feedback: Record<string, MessageFeedbackValue | null> = {
    ...initial,
    ...overrides,
  };
  const confirmedOf = (id: string) =>
    track.confirmed.has(id)
      ? (track.confirmed.get(id) ?? null)
      : (initial[id] ?? null);

  function enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
    const run = (track.queues.get(id) ?? Promise.resolve()).then(task, task);
    track.queues.set(
      id,
      run.catch(() => undefined),
    );
    return run;
  }

  function rate(messageId: string, rating: MessageFeedbackRating | null) {
    const click = (track.clicks.get(messageId) ?? 0) + 1;
    track.clicks.set(messageId, click);
    setOverrides((current) => ({
      ...current,
      [messageId]: nextFeedbackValue(
        Object.hasOwn(current, messageId)
          ? (current[messageId] ?? null)
          : (initial[messageId] ?? null),
        rating,
      ),
    }));
    if (rating) {
      setDialog({ messageId, rating, open: true });
    }
    enqueue(messageId, () => saveRating(messageId, rating)).then((result) => {
      const latest = track.clicks.get(messageId) === click;
      if (result.ok) {
        track.confirmed.set(messageId, result.value);
        if (latest) {
          setOverrides((current) => ({
            ...current,
            [messageId]: result.value,
          }));
        }
        return;
      }
      if (!latest) {
        // A newer click is on its way; its own result decides.
        return;
      }
      setOverrides((current) => ({
        ...current,
        [messageId]: confirmedOf(messageId),
      }));
      setDialog((current) =>
        current?.messageId === messageId
          ? { ...current, open: false }
          : current,
      );
      toast.add({
        title: t("ratingFailed"),
        description: "reason" in result ? t(result.reason) : result.error,
        type: "error",
      });
    });
  }

  async function sendNote(
    messageId: string,
    rating: MessageFeedbackRating,
    comment: string,
  ) {
    const result = await enqueue(messageId, async () => {
      // The rating did not save (its failure closed the dialog already).
      if (track.confirmed.get(messageId)?.rating !== rating) {
        return null;
      }
      return setFeedbackCommentAction({ messageId, comment }).catch(() => ({
        ok: false as const,
        error: t("offline"),
      }));
    });
    if (!result) {
      return false;
    }
    if (!result.ok) {
      toast.add({
        title: t("noteFailed"),
        description: result.error,
        type: "error",
      });
      return false;
    }
    track.confirmed.set(messageId, result.data);
    setOverrides((current) => ({ ...current, [messageId]: result.data }));
    toast.add({ title: t("thanks"), type: "success" });
    return true;
  }

  const dialogProps: FeedbackDialogProps = {
    open: dialog?.open ?? false,
    rating: dialog?.rating ?? "up",
    onOpenChange: (open) =>
      setDialog((current) => (current ? { ...current, open } : current)),
    onSend: (comment) =>
      dialog
        ? sendNote(dialog.messageId, dialog.rating, comment)
        : Promise.resolve(false),
  };

  return { feedback, onRate: enabled ? rate : undefined, dialog: dialogProps };
}
