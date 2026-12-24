import { UserMessage } from "@/components/chat/message-body";
import type { StoryFile } from "@/components/storyboard/types";
import {
  ChatMessageActions,
  ChatMessageCopyAction,
} from "@/components/ui/chat-message-actions";
import { MessageFooter } from "@/components/ui/message";
import { MessageCredits } from "@/components/ui/message-credits";
import { MessageTime } from "@/components/ui/message-time";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const AGES = [
  0,
  MINUTE,
  42 * MINUTE,
  HOUR,
  5 * HOUR,
  DAY,
  9 * DAY,
  70 * DAY,
  800 * DAY,
];

export const stories: StoryFile = {
  description:
    "How long ago a message was sent, in its action row. The full date is the title; the words follow the reader's clock.",
  layout: "padded",
  stories: [
    {
      name: "In a conversation",
      render: () => (
        <div className="flex w-160 max-w-full flex-col gap-6">
          <UserMessage
            message={{
              id: "user",
              role: "user",
              parts: [{ type: "text", text: "What changed in Q3?" }],
              metadata: { sentAt: Date.now() - HOUR },
            }}
          />
          <MessageFooter>
            <ChatMessageActions>
              <ChatMessageCopyAction value="Hello" />
              <MessageCredits micros={3_272_500} />
              <MessageTime sentAt={Date.now() - 58 * MINUTE} />
            </ChatMessageActions>
          </MessageFooter>
        </div>
      ),
    },
    {
      name: "Ages",
      render: () => (
        <div className="flex flex-col items-start">
          {AGES.map((age) => (
            <MessageTime key={age} sentAt={Date.now() - age} />
          ))}
        </div>
      ),
    },
  ],
};
