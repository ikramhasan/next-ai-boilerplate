import {
  ArrowRightLeftIcon,
  FlaskConicalIcon,
  ScrollTextIcon,
  SquareIcon,
} from "lucide-react";
import { useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatNotice,
  ChatNoticeAction,
  ChatNoticeIcon,
  ChatNoticeText,
} from "@/components/ui/chat-notice";
import {
  Message,
  MessageAvatar,
  MessageContent,
} from "@/components/ui/message";

function UsageStory() {
  return (
    <div className="mx-auto w-full max-w-2xl">
      <Message>
        <MessageAvatar>AI</MessageAvatar>
        <MessageContent>
          <p>
            Here are three ideas for the launch email. The first leans on the
            new pricing, the second on
          </p>
          <ChatNotice>
            <ChatNoticeIcon>
              <SquareIcon />
            </ChatNoticeIcon>
            <ChatNoticeText>You stopped this response.</ChatNoticeText>
            <ChatNoticeAction>Continue</ChatNoticeAction>
          </ChatNotice>
        </MessageContent>
      </Message>
    </div>
  );
}

function NoticesStory() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <ChatNotice>
        <ChatNoticeIcon>
          <SquareIcon />
        </ChatNoticeIcon>
        <ChatNoticeText>You stopped this response.</ChatNoticeText>
      </ChatNotice>
      <ChatNotice>
        <ChatNoticeIcon>
          <ArrowRightLeftIcon />
        </ChatNoticeIcon>
        <ChatNoticeText>
          Answered by Claude Haiku 4.5 because Claude Opus 4.5 declined.
        </ChatNoticeText>
        <ChatNoticeAction>Why?</ChatNoticeAction>
      </ChatNotice>
      <ChatNotice>
        <ChatNoticeIcon>
          <FlaskConicalIcon />
        </ChatNoticeIcon>
        <ChatNoticeText>
          Running on a mock model. Replies are canned (development only).
        </ChatNoticeText>
      </ChatNotice>
      <ChatNotice align="center">
        <ChatNoticeIcon>
          <ScrollTextIcon />
        </ChatNoticeIcon>
        <ChatNoticeText>Earlier messages were summarised</ChatNoticeText>
      </ChatNotice>
      <ChatNotice>Plain text, no icon or action.</ChatNotice>
    </div>
  );
}

// Stopping, then continuing, swaps the notice in and out of the thread.
function InteractiveStory() {
  const [stopped, setStopped] = useState(true);
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
      <p className="text-sm">
        The migration touches three tables: accounts, sessions and
        {stopped ? "" : " verification tokens, each with a new index."}
      </p>
      {stopped ? (
        <ChatNotice>
          <ChatNoticeIcon>
            <SquareIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>You stopped this response.</ChatNoticeText>
          <ChatNoticeAction onClick={() => setStopped(false)}>
            Continue
          </ChatNoticeAction>
        </ChatNotice>
      ) : (
        <ChatNotice>
          <ChatNoticeText>Continued.</ChatNoticeText>
          <ChatNoticeAction onClick={() => setStopped(true)}>
            Reset
          </ChatNoticeAction>
        </ChatNotice>
      )}
    </div>
  );
}

function WorstCaseStory() {
  return (
    <div className="flex w-full flex-col gap-6">
      <div className="w-full max-w-xs rounded-2xl border border-dashed border-border p-3">
        <div className="flex flex-col gap-4">
          <ChatNotice>
            <ChatNoticeIcon>
              <ArrowRightLeftIcon />
            </ChatNoticeIcon>
            <ChatNoticeText>
              Answered by us.anthropic.claude-haiku-4-5-20251001-v1:0 because
              anthropic.claude-opus-4-5-20251101-v1:0 declined the request
            </ChatNoticeText>
            <ChatNoticeAction>
              Erneut mit dem ursprünglichen Modell
            </ChatNoticeAction>
          </ChatNotice>
          <ChatNotice align="center">
            <ChatNoticeText>
              Die früheren Nachrichten wurden zusammengefasst, um Platz zu
              sparen
            </ChatNoticeText>
          </ChatNotice>
          <ChatNotice align="center">
            <ChatNoticeText>已总结较早的消息</ChatNoticeText>
          </ChatNotice>
        </div>
      </div>
      <div dir="rtl" className="w-full max-w-md">
        <ChatNotice>
          <ChatNoticeIcon>
            <SquareIcon />
          </ChatNoticeIcon>
          <ChatNoticeText>لقد أوقفت هذه الإجابة.</ChatNoticeText>
          <ChatNoticeAction>متابعة</ChatNoticeAction>
        </ChatNotice>
      </div>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    'A quiet inline line inside the thread for facts that aren\'t errors. Optional icon and inline action; `align="center"` adds rules either side for notices that sit between turns.',
  layout: "padded",
  stories: [
    {
      name: "Usage",
      description: "Under a reply the user stopped.",
      render: UsageStory,
    },
    {
      name: "Notices",
      description:
        "Stopped, fallback model, mock model, summarised history, plain.",
      render: NoticesStory,
    },
    {
      name: "Interactive",
      description: "The inline action replaces the notice.",
      render: InteractiveStory,
    },
    {
      name: "Worst case",
      description:
        "Unbroken model ids, a long German action, Chinese and German centered notices, a 320px column, and right-to-left.",
      render: WorstCaseStory,
    },
  ],
};
