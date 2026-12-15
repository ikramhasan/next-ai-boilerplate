import { useState } from "react";
import {
  AdminChatReadOnlyNote,
  AdminChatTranscript,
  type AdminChatTranscriptData,
} from "@/components/admin/admin-chat-view";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { BranchInfo } from "@/lib/chat-ui/chat-snapshot";
import {
  ANSWERED_QUESTION_THREAD,
  APPROVAL_THREAD,
  ATTACHMENT_THREAD,
  longThread,
  QUESTION_THREAD,
  SHORT_THREAD,
  STOPPED_THREAD,
  STREAMING_THREAD,
  TOOL_THREAD,
} from "@/stories/fixtures/chat-fixtures";

/** Stable ids per story (the fixtures' ids depend on module load order). */
function thread(
  prefix: string,
  ...parts: (readonly ChatUIMessage[])[]
): ChatUIMessage[] {
  return parts
    .flat()
    .map((message, index) => ({ ...message, id: `${prefix}-${index}` }));
}

const MIXED = thread(
  "mixed",
  SHORT_THREAD,
  ATTACHMENT_THREAD,
  TOOL_THREAD,
  ANSWERED_QUESTION_THREAD,
  APPROVAL_THREAD,
  STOPPED_THREAD,
);

function Frame({
  owner = "Ada Lovelace",
  children,
}: {
  owner?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <AdminChatReadOnlyNote owner={owner} />
      {children}
    </div>
  );
}

/** Versions switch locally here; in the app they set `?message=`. */
function Branching({ messages }: { messages: ChatUIMessage[] }) {
  const answer = messages.findLast((message) => message.role === "assistant");
  const [focus, setFocus] = useState<string | null>(null);
  const [index, setIndex] = useState(2);
  const branches: Record<string, BranchInfo> = answer
    ? {
        [answer.id]: {
          index,
          count: 3,
          siblingIds: ["version-0", "version-1", "version-2"],
        },
      }
    : {};
  const data: AdminChatTranscriptData = {
    messages,
    branches,
    focusMessageId: focus,
    writingMessageId: null,
  };
  return (
    <AdminChatTranscript
      data={data}
      onBranchChange={(siblingId, messageId) => {
        setIndex(Number(siblingId.split("-")[1]));
        setFocus(null);
        // Mark the switched message, as the deep link does.
        requestAnimationFrame(() => setFocus(messageId));
      }}
      attachmentSource={(id) =>
        `/api/admin/users/0193b2a4-0000-7000-8000-000000000001/chats/0193b2a4-0000-7000-8000-000000000002/attachments/${id}`
      }
    />
  );
}

function view(
  messages: ChatUIMessage[],
  patch: Partial<AdminChatTranscriptData> = {},
): AdminChatTranscriptData {
  return {
    messages,
    branches: {},
    focusMessageId: null,
    writingMessageId: null,
    ...patch,
  };
}

const HUNDREDS = thread("long", longThread(150));
const RATED = thread("rated", SHORT_THREAD, TOOL_THREAD, STOPPED_THREAD);
const WAITING_APPROVAL = thread("approval", SHORT_THREAD, APPROVAL_THREAD);
const WAITING_QUESTION = thread("question", SHORT_THREAD, QUESTION_THREAD);
const RATED_IDS = RATED.filter((message) => message.role === "assistant").map(
  (message) => message.id,
);
const STREAMING = thread("streaming", STREAMING_THREAD);

export const stories: StoryFile = {
  description:
    "An admin's read-only view of a user's chat: the note that says so (and that opening it was recorded), then the conversation drawn with the chat's own message components and nothing that acts: no composer, no regenerate, no approving or answering. Versions switch through the URL (`?message=`), which scrolls to the message and marks it briefly.",
  layout: "padded",
  stories: [
    {
      name: "Demo",
      render: () => (
        <Frame>
          <AdminChatTranscript
            data={view(MIXED)}
            attachmentSource={(id) =>
              `/api/admin/users/0193b2a4-0000-7000-8000-000000000001/chats/0193b2a4-0000-7000-8000-000000000002/attachments/${id}`
            }
          />
        </Frame>
      ),
    },
    {
      name: "Versions",
      description:
        "The last answer has three versions; switching one marks it, as `?message=` does.",
      render: () => (
        <Frame>
          <Branching messages={thread("versions", SHORT_THREAD, TOOL_THREAD)} />
        </Frame>
      ),
    },
    {
      name: "Still being written",
      description:
        "A snapshot of an answer that was streaming when the page was read: shown as stored, with a note.",
      render: () => (
        <Frame>
          <AdminChatTranscript
            data={view(STREAMING, {
              writingMessageId: STREAMING.at(-1)?.id ?? null,
            })}
          />
        </Frame>
      ),
    },
    {
      name: "Worst case",
      description:
        "A long owner name, 300 messages, deep-linked to one in the middle.",
      render: () => (
        <Frame owner="Aleksandra Wiśniewska-Kowalczyk (bartholomew.fitzgerald@northwind-industries-holdings.example.com)">
          <AdminChatTranscript
            data={view(HUNDREDS, { focusMessageId: "long-151" })}
          />
        </Frame>
      ),
    },
    {
      name: "Rated, with notes",
      description:
        "The owner's ratings as the footer's read-only mark, and a note they wrote under its answer; arriving through a feedback row (`?message=`) marks the answer.",
      render: () => (
        <Frame>
          <AdminChatTranscript
            data={view(RATED, {
              focusMessageId: RATED_IDS[2] ?? null,
              feedback: {
                [RATED_IDS[0] ?? ""]: { rating: "up", comment: null },
                [RATED_IDS[1] ?? ""]: {
                  rating: "up",
                  comment: "Clear and quick, exactly what I asked for.",
                },
                [RATED_IDS[2] ?? ""]: {
                  rating: "down",
                  comment: `It went off on a tangent, so I stopped it.\n\nhttps://northwind-industries-holdings.example.com/${"x".repeat(300)}`,
                },
              },
            })}
          />
        </Frame>
      ),
    },
    {
      name: "Waiting for the user",
      description:
        "The latest turn still waits for an approval or for answers: it says so, with no buttons or fields. An older stopped answer says the user stopped it.",
      render: () => (
        <div className="flex flex-col gap-10">
          <Frame>
            <AdminChatTranscript data={view(WAITING_APPROVAL)} />
          </Frame>
          <Frame>
            <AdminChatTranscript data={view(WAITING_QUESTION)} />
          </Frame>
          <Frame>
            <AdminChatTranscript
              data={view(thread("stopped", STOPPED_THREAD))}
            />
          </Frame>
        </div>
      ),
    },
    {
      name: "Empty",
      description: "A chat with no stored messages on its selected version.",
      render: () => (
        <Frame>
          <AdminChatTranscript data={view([])} />
        </Frame>
      ),
    },
  ],
};
