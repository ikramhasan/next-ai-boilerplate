import { useState } from "react";
import { AssistantMessage, UserMessage } from "@/components/chat/chat-message";
import { ReasoningTimesProvider } from "@/components/chat/message-parts";
import type { StoryFile } from "@/components/storyboard/types";
import type { RunData } from "@/components/ui/run-inspector";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { AskUserOutput } from "@/lib/ai/tools/schemas";
import {
  ANSWERED_QUESTION_THREAD,
  APPROVAL_THREAD,
  ATTACHMENT_THREAD,
  DECLINED_THREAD,
  errorThread,
  FALLBACK_THREAD,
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

const RUN: RunData = {
  model: "claude-opus-5-5",
  durationMs: 6_400,
  totalTokens: 20_116,
  cost: 0.0187,
  steps: [
    {
      type: "model",
      id: "m1",
      model: "claude-opus-5-5",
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

function Thread({
  messages,
  streaming = false,
  branch,
}: {
  messages: ChatUIMessage[];
  streaming?: boolean;
  branch?: { count: number };
}) {
  const [index, setIndex] = useState(0);
  const [approved, setApproved] = useState<boolean | null>(null);
  const [answers, setAnswers] = useState<AskUserOutput | null>(null);
  return (
    <ReasoningTimesProvider times={TIMES}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        {messages.map((message, position) =>
          message.role === "user" ? (
            <UserMessage key={message.id} message={message} />
          ) : (
            <AssistantMessage
              key={message.id}
              message={withAnswers(answered(message, approved), answers)}
              streaming={streaming && position === messages.length - 1}
              isLast={position === messages.length - 1}
              branch={
                branch
                  ? { index, count: branch.count, onIndexChange: setIndex }
                  : undefined
              }
              onRegenerate={() => undefined}
              onApproval={(_id, ok) => setApproved(ok)}
              onAnswer={(_id, output) => setAnswers(output)}
              loadTrace={() => Promise.resolve(RUN)}
            />
          ),
        )}
      </div>
    </ReasoningTimesProvider>
  );
}

/** Shows the card moving on once Approve or Decline is pressed. */
function answered(
  message: ChatUIMessage,
  approved: boolean | null,
): ChatUIMessage {
  if (approved === null) {
    return message;
  }
  return {
    ...message,
    parts: message.parts.map((part) =>
      (part.type === "tool-sendNoteToSelf" ||
        part.type === "tool-requestApproval") &&
      part.state === "approval-requested"
        ? {
            ...part,
            state: "approval-responded",
            approval: { id: part.approval.id, approved },
          }
        : part,
    ),
  };
}

/** Shows the answers card once the questions are answered. */
function withAnswers(
  message: ChatUIMessage,
  answers: AskUserOutput | null,
): ChatUIMessage {
  if (answers === null) {
    return message;
  }
  return {
    ...message,
    metadata: { ...message.metadata, status: "completed" },
    parts: message.parts.map((part) =>
      part.type === "tool-askUser" && part.state === "input-available"
        ? { ...part, state: "output-available", output: answers }
        : part,
    ),
  } as ChatUIMessage;
}

const ERRORS = [
  ["rate-limited", "Claude is receiving too many requests right now.", 30],
  ["overloaded", "Claude is overloaded at the moment. Try again shortly."],
  ["refused", "Claude declined to answer this request."],
  [
    "context-length",
    "This conversation is too long for the model. Start a new chat or remove attachments.",
  ],
  ["network", "The connection to Claude was lost before the answer finished."],
  ["spend-limit", "The usage limit has been reached."],
  ["generic", "Something went wrong while answering. Try again."],
] as const;

const ERROR_THREADS = ERRORS.map(([kind, message, retryAfter]) => ({
  kind,
  messages: errorThread(kind, message, retryAfter),
}));

export const stories: StoryFile = {
  description:
    "One message of a conversation rendered from a `ChatUIMessage`: every part through the design system (markdown, reasoning, tools with approvals, attachments), the status pieces (errors with retry, stopped and fallback notices) and the footer (copy, regenerate, versions, run details, usage).",
  layout: "padded",
  stories: [
    {
      name: "Answer with markdown",
      render: () => <Thread messages={SHORT_THREAD} />,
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
        "A background tool folds into the thinking block with the reasoning around it. Open it to see the steps.",
      render: () => <Thread messages={TOOL_THREAD} />,
    },
    {
      name: "Working",
      description:
        "A background tool running: the block's label says what it is doing.",
      render: () => <Thread messages={WORKING_THREAD} streaming />,
    },
    {
      name: "Web search",
      description:
        "searchWeb and readWebPage fold into the thinking block. Links in the answer stay ordinary links. The footer's sources action opens a panel listing every page found, cited ones first.",
      render: () => <Thread messages={SEARCH_THREAD} />,
    },
    {
      name: "Searching",
      description:
        "A search running: the block's label says what it looks for.",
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
        "Send note or Decline to see the request settle into the answer card.",
      render: () => <Thread messages={APPROVAL_THREAD} />,
    },
    { name: "Declined", render: () => <Thread messages={DECLINED_THREAD} /> },
    {
      name: "Asking permission",
      description:
        "requestApproval: the model says what it will do and waits. Approve or Decline to see the card move on.",
      render: () => <Thread messages={PERMISSION_THREAD} />,
    },
    {
      name: "Questions",
      description:
        "The model asks before it acts (askUser): one question at a time, with Skip, and a typed Other. Send the answers to see the answers card.",
      render: () => <Thread messages={QUESTION_THREAD} />,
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
      render: () => <Thread messages={WORST_CASE_QUESTION_THREAD} />,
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
      name: "Fallback model",
      render: () => <Thread messages={FALLBACK_THREAD} />,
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
