import {
  ClipboardCheckIcon,
  ClipboardIcon,
  EllipsisIcon,
  FlagIcon,
  HeartIcon,
  PencilIcon,
  RefreshCwIcon,
  Share2Icon,
  ThumbsDownIcon,
  ThumbsUpIcon,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  ChatMessageAction,
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Message,
  MessageAvatar,
  MessageContent,
  MessageFooter,
} from "@/components/ui/message";

function AssistantMessage({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  return (
    <Message className="max-w-xl">
      <MessageAvatar>AI</MessageAvatar>
      <MessageContent>
        <p>{text}</p>
        <MessageFooter>
          <ChatMessageActions>{children}</ChatMessageActions>
        </MessageFooter>
      </MessageContent>
    </Message>
  );
}

// Thumbs up/down: one choice at a time, pressing it again clears it.
function FeedbackActions() {
  const [feedback, setFeedback] = useState<"good" | "bad" | null>(null);

  return (
    <>
      <ChatMessageAction
        aria-label="Good response"
        aria-pressed={feedback === "good"}
        onClick={() => setFeedback(feedback === "good" ? null : "good")}
      >
        <ThumbsUpIcon />
      </ChatMessageAction>
      <ChatMessageAction
        aria-label="Bad response"
        aria-pressed={feedback === "bad"}
        onClick={() => setFeedback(feedback === "bad" ? null : "bad")}
      >
        <ThumbsDownIcon />
      </ChatMessageAction>
    </>
  );
}

function MoreActions() {
  return (
    <DropdownMenu>
      <ChatMessageAction
        aria-label="More actions"
        render={<DropdownMenuTrigger />}
      >
        <EllipsisIcon />
      </ChatMessageAction>
      <DropdownMenuContent className="min-w-40">
        <DropdownMenuItem>
          <Share2Icon />
          Share
        </DropdownMenuItem>
        <DropdownMenuItem variant="destructive">
          <FlagIcon />
          Report
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const DEFAULT_TEXT =
  "Assistant responses can expose quick actions beneath the message body.";

export const stories: StoryFile = {
  description:
    "Icon actions under a message: copy, feedback, regenerate, edit. Inside a MessageFooter they stay at 50% until the message is hovered or an action is focused.",
  stories: [
    {
      name: "Default",
      description:
        "Copy swaps to a check for 2s. Feedback stays pressed until cleared.",
      render: () => (
        <AssistantMessage text={DEFAULT_TEXT}>
          <ChatMessageCopyAction value={DEFAULT_TEXT} />
          <FeedbackActions />
          <ChatMessageAction aria-label="Regenerate">
            <RefreshCwIcon />
          </ChatMessageAction>
          <MoreActions />
        </AssistantMessage>
      ),
    },
    {
      name: "Minimal",
      description: "A smaller set when only one or two actions are needed.",
      render: () => (
        <AssistantMessage text="Minimal action set for compact layouts.">
          <ChatMessageCopyAction value="Minimal action set for compact layouts." />
          <MoreActions />
        </AssistantMessage>
      ),
    },
    {
      name: "Custom icons",
      description: "Bring your own icons, including the copy and copied icons.",
      render: () => (
        <AssistantMessage text="Swap the preset icons for your own icon set.">
          <ChatMessageCopyAction
            value="Swap the preset icons for your own icon set."
            icon={<ClipboardIcon className="text-primary" />}
            copiedIcon={<ClipboardCheckIcon className="text-primary" />}
          />
          <ChatMessageAction aria-label="Good response">
            <HeartIcon className="text-success" />
          </ChatMessageAction>
        </AssistantMessage>
      ),
    },
    {
      name: "User message",
      description: "Edit and copy under the user's bubble, aligned to the end.",
      render: () => (
        <Message align="end" className="max-w-xl">
          <MessageContent>
            <Bubble align="end">
              <BubbleContent>
                Summarize the release notes for Tailwind CSS v4.
              </BubbleContent>
            </Bubble>
            <MessageFooter>
              <ChatMessageActions>
                <ChatMessageAction aria-label="Edit">
                  <PencilIcon />
                </ChatMessageAction>
                <ChatMessageCopyAction value="Summarize the release notes for Tailwind CSS v4." />
              </ChatMessageActions>
            </MessageFooter>
          </MessageContent>
        </Message>
      ),
    },
  ],
};
