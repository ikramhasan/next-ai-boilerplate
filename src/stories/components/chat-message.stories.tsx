import { useState } from "react";
import { AssistantMessage } from "@/components/chat/chat-message";
import { ChatTrayProvider } from "@/components/chat/chat-tray";
import { FeedbackDialog } from "@/components/chat/feedback-dialog";
import { UserMessage } from "@/components/chat/message-body";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { RunData } from "@/components/ui/run-inspector";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import {
  type MessageFeedbackRating,
  type MessageFeedbackValue,
  nextFeedbackValue,
} from "@/lib/feedback/types";
import {
  ANSWERED_QUESTION_THREAD,
  APPROVAL_THREAD,
  ATTACHMENT_THREAD,
  COMPACTED_THREAD,
  COMPACTING_THREAD,
  DECLINED_THREAD,
  errorThread,
  FALLBACK_THREAD,
  LENGTH_THREAD,
  PAUSED_THREAD,
  PERMISSION_THREAD,
  QUESTION_THREAD,
  SEARCH_THREAD,
  SEARCHING_THREAD,
  SHORT_THREAD,
  STOPPED_THREAD,
  STREAMING_THREAD,
  THINKING_THREAD,
  TOOL_THREAD,
  UNANSWERED_QUESTION_THREAD,
  WORKING_THREAD,
  WORST_CASE_QUESTION_THREAD,
  WORST_CASE_SEARCH_THREAD,
} from "@/stories/fixtures/chat-fixtures";
import { StoryComposer, useStoryTray } from "@/stories/fixtures/tray-story";

const RUN: RunData = {
  model: "claude-opus-5-6",
  durationMs: 6_400,
  totalTokens: 20_116,
  cost: 0.0187,
  steps: [
    {
      type: "model",
      id: "m1",
      model: "claude-opus-5-6",
      status: "success",
      offsetMs: 0,
      durationMs: 6_400,
      timeToFirstTokenMs: 820,
      inputTokens: 1_204,
      cacheReadTokens: 18_400,
      outputTokens: 512,
      reasoningTokens: 140,
      cost: 0.0187,
      finishReason: "stop",
    },
  ],
};

const TIMES = { times: new Map(), measuring: () => false };

/**
 * Ratings: `interactive` behaves like the chat (thumbs, the note dialog);
 * `read-only` shows a stored rating as a mark (an admin's view).
 */
interface ThreadFeedback {
  mode: "interactive" | "read-only";
  initial?: MessageFeedbackValue | null;
}

/** Ratings by message id; `initial` is the last answer's. */
function useStoryFeedback(
  messages: ChatUIMessage[],
  initial: MessageFeedbackValue | null,
) {
  const lastId = messages.findLast(
    (message) => message.role === "assistant",
  )?.id;
  const [values, setValues] = useState<
    Record<string, MessageFeedbackValue | null>
  >(() => (lastId && initial ? { [lastId]: initial } : {}));
  const [dialog, setDialog] = useState<{
    messageId: string;
    rating: MessageFeedbackRating;
    open: boolean;
  }>({ messageId: "", rating: "up", open: false });
  return {
    valueOf: (id: string) => values[id] ?? null,
    rate: (id: string, rating: MessageFeedbackRating | null) => {
      setValues((current) => ({
        ...current,
        [id]: nextFeedbackValue(current[id] ?? null, rating),
      }));
      if (rating) {
        setDialog({ messageId: id, rating, open: true });
      }
    },
    dialog: (
      <FeedbackDialog
        open={dialog.open}
        rating={dialog.rating}
        onOpenChange={(open) => setDialog((current) => ({ ...current, open }))}
        onSend={async (comment) => {
          setValues((current) => {
            const value = current[dialog.messageId];
            return value
              ? { ...current, [dialog.messageId]: { ...value, comment } }
              : current;
          });
          return true;
        }}
      />
    ),
  };
}

function Thread({
  messages: initial,
  streaming = false,
  branch,
  feedback,
  readOnly = false,
  composer = false,
}: {
  messages: ChatUIMessage[];
  streaming?: boolean;
  branch?: { count: number };
  feedback?: ThreadFeedback;
  /** Someone else's chat (an admin's view): no handlers, neutral wording. */
  readOnly?: boolean;
  /** The composer under the thread, with what the answer waits for on it. */
  composer?: boolean;
}) {
  const rating = useStoryFeedback(initial, feedback?.initial ?? null);
  const [index, setIndex] = useState(0);
  const { messages, tray, draft } = useStoryTray(initial, { readOnly });
  const branchInfo = branch
    ? { index, count: branch.count, onIndexChange: setIndex }
    : undefined;
  function feedbackFor(id: string) {
    if (!feedback) {
      return undefined;
    }
    return {
      value: rating.valueOf(id),
      onRate:
        feedback.mode === "interactive"
          ? (next: MessageFeedbackRating | null) => rating.rate(id, next)
          : undefined,
    };
  }
  return (
    <ChatTrayProvider value={tray.value}>
      <ReasoningTimesProvider times={TIMES}>
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {messages.map((message, position) =>
            message.role === "user" ? (
              <UserMessage key={message.id} message={message} />
            ) : (
              <AssistantMessage
                key={message.id}
                message={message}
                streaming={streaming && position === messages.length - 1}
                isLast={position === messages.length - 1}
                branch={branchInfo}
                readOnly={readOnly}
                onRegenerate={readOnly ? undefined : () => undefined}
                loadTrace={() => Promise.resolve(RUN)}
                feedback={feedbackFor(message.id)}
              />
            ),
          )}
          {composer && !readOnly ? (
            <StoryComposer tray={tray.tray} typed={tray.typed} draft={draft} />
          ) : null}
        </div>
        {feedback ? rating.dialog : null}
      </ReasoningTimesProvider>
    </ChatTrayProvider>
  );
}

const REPLY_THREAD: ChatUIMessage[] = [
  {
    id: "reply-question",
    role: "user",
    parts: [
      {
        type: "text",
        text: "> On an SSD, a fresh, erased cell actually reads as a one. So a blank drive is basically all ones.\n\nWhy does erased mean one?\n\n> When you delete a file, the data often just sits there\n\nCan someone recover it?\n\nKeep it short please.",
      },
    ],
  },
];

const ERRORS = [
  ["rate-limited", "Claude is receiving too many requests right now.", 30],
  ["overloaded", "Claude is overloaded at the moment. Try again shortly."],
  ["refused", "Claude declined to answer this request."],
  [
    "context-length",
    "This conversation is too long for the model. Start a new chat or remove attachments.",
  ],
  ["network", "The connection to Claude was lost before the answer finished."],
  ["spend-limit", "Chat isn't available right now. Try again later."],
  ["generic", "Something went wrong while answering. Try again."],
] as const;

const ERROR_THREADS = ERRORS.map(([kind, message, retryAfter]) => ({
  kind,
  messages: errorThread(kind, message, retryAfter),
}));

export const stories: StoryFile = {
  description:
    "One message of a conversation rendered from a `ChatUIMessage`: every part through the design system (markdown, reasoning, tools with approvals, attachments), the status pieces (errors with retry, stopped and fallback notices) and the footer (copy, rating, regenerate, versions, run details, usage).",
  layout: "padded",
  stories: [
    {
      name: "Answer with markdown",
      render: () => <Thread messages={SHORT_THREAD} />,
    },
    {
      name: "Reply to passages",
      description:
        "A question that quotes what it is about: `> ` lines are quotes, the rest is shown as typed.",
      render: () => <Thread messages={REPLY_THREAD} />,
    },
    {
      name: "Thinking",
      description: "Before the first token: the row the reasoning will take.",
      render: () => <Thread messages={THINKING_THREAD} streaming />,
    },
    {
      name: "Streaming",
      render: () => <Thread messages={STREAMING_THREAD} streaming />,
    },
    {
      name: "Tool call",
      description:
        "Reasoning and a background tool are rows where they happened. Open one to see the steps.",
      render: () => <Thread messages={TOOL_THREAD} />,
    },
    {
      name: "Working",
      description:
        "A background tool running: the row's label says what it is doing.",
      render: () => <Thread messages={WORKING_THREAD} streaming />,
    },
    {
      name: "Web search",
      description:
        "searchWeb and readWebPage are one row; a search opens onto its pages. The footer's sources action lists every page found, cited ones first.",
      render: () => <Thread messages={SEARCH_THREAD} />,
    },
    {
      name: "Searching",
      description: "A search running: the row's label says what it looks for.",
      render: () => <Thread messages={SEARCHING_THREAD} streaming />,
    },
    {
      name: "Web search, worst case",
      description:
        "Fourteen sources (+N more), a 150-character title, an unbreakable URL and site name, CJK, Arabic, Cyrillic and emoji, a failed page read, and a link that is not a source.",
      render: () => <Thread messages={WORST_CASE_SEARCH_THREAD} />,
    },
    {
      name: "Approval pending",
      description:
        "A waiting line in the message, the request on the composer. Answer it to see the row.",
      render: () => <Thread messages={APPROVAL_THREAD} composer />,
    },
    { name: "Declined", render: () => <Thread messages={DECLINED_THREAD} /> },
    {
      name: "Asking permission",
      description: "requestApproval: the model says what it will do and waits.",
      render: () => <Thread messages={PERMISSION_THREAD} composer />,
    },
    {
      name: "Questions",
      description:
        "askUser on the composer, one question at a time. A typed answer comes from the composer's field.",
      render: () => <Thread messages={QUESTION_THREAD} composer />,
    },
    {
      name: "Questions answered",
      render: () => <Thread messages={ANSWERED_QUESTION_THREAD} />,
    },
    {
      name: "Questions not answered",
      description: "The user wrote a new message instead of answering.",
      render: () => <Thread messages={UNANSWERED_QUESTION_THREAD} />,
    },
    {
      name: "Questions, worst case",
      description:
        "Four questions, six long options, an unbreakable URL, emoji, RTL, CJK and Cyrillic text, one-letter labels.",
      render: () => <Thread messages={WORST_CASE_QUESTION_THREAD} composer />,
    },
    {
      name: "Attachments",
      render: () => <Thread messages={ATTACHMENT_THREAD} />,
    },
    {
      name: "Versions",
      render: () => <Thread messages={SHORT_THREAD} branch={{ count: 3 }} />,
    },
    { name: "Stopped", render: () => <Thread messages={STOPPED_THREAD} /> },
    {
      name: "Cut short",
      description:
        "Answers that ended before they were finished: an earlier one says so in place; the latest one's reason and Continue are on the composer.",
      render: () => (
        <Thread messages={[...LENGTH_THREAD, ...PAUSED_THREAD]} composer />
      ),
    },
    {
      name: "Rating",
      description:
        "Thumbs up or down on a finished answer: the thumb fills at once and the note dialog opens. Press the chosen thumb again to clear the rating; press the other to switch.",
      render: () => (
        <Thread messages={SHORT_THREAD} feedback={{ mode: "interactive" }} />
      ),
    },
    {
      name: "Rated",
      description: "A rating saved earlier, as it shows after a reload.",
      render: () => (
        <Thread
          messages={STOPPED_THREAD}
          feedback={{
            mode: "interactive",
            initial: { rating: "down", comment: "Cut off too early." },
          }}
        />
      ),
    },
    {
      name: "Rating, read-only",
      description:
        "Without a rating handler (an admin's view of someone's chat): the rating is a mark that cannot be pressed; no rating shows nothing.",
      render: () => (
        <Thread
          messages={SHORT_THREAD}
          feedback={{
            mode: "read-only",
            initial: { rating: "up", comment: null },
          }}
        />
      ),
    },
    {
      name: "Read-only",
      description:
        "Someone else's chat (`readOnly`, no handlers; an admin's view): a stopped answer says the user stopped it, and an approval or questions still waiting on the latest turn say they wait for the user, with no buttons or fields.",
      render: () => (
        <div className="flex flex-col gap-10">
          <Thread messages={STOPPED_THREAD} readOnly />
          <Thread messages={PAUSED_THREAD} readOnly />
          <Thread messages={APPROVAL_THREAD} readOnly />
          <Thread messages={QUESTION_THREAD} readOnly />
        </div>
      ),
    },
    {
      name: "Fallback model",
      render: () => <Thread messages={FALLBACK_THREAD} />,
    },
    {
      name: "Compacting",
      description:
        "A long chat: the turn summarizes the earlier messages before it answers.",
      render: () => <Thread messages={COMPACTING_THREAD} streaming />,
    },
    {
      name: "Compacted",
      description:
        "The answer started from a summary of the messages before it.",
      render: () => <Thread messages={COMPACTED_THREAD} />,
    },
    {
      name: "Errors",
      description: "Every error kind a turn can end with.",
      render: () => (
        <div className="flex flex-col gap-10">
          {ERROR_THREADS.map(({ kind, messages }) => (
            <Thread key={kind} messages={messages} />
          ))}
        </div>
      ),
    },
  ],
};
