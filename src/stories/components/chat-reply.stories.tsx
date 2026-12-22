import { useState } from "react";
import { MessageList } from "@/components/chat/conversation";
import { ReplyChips } from "@/components/chat/reply-chips";
import {
  ReplyDock,
  ReplyDockSlot,
  ReplyEditor,
} from "@/components/chat/reply-editor";
import { useReplies } from "@/components/chat/use-replies";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { formatReplies } from "@/lib/chat-ui/reply-format";

const THREAD: ChatUIMessage[] = [
  {
    id: "reply-story-question",
    role: "user",
    parts: [{ type: "text", text: "Is an empty SSD actually full?" }],
  },
  {
    id: "reply-story-answer",
    role: "assistant",
    metadata: { status: "completed" },
    parts: [
      {
        type: "text",
        text: [
          "Ha, it's half true. It depends on what “full” means.",
          "On an SSD, a fresh, erased cell actually reads as a **one**. So a blank drive is basically all ones. When you write data, the drive flips some of those cells to zeros.",
          "- An erased cell has its trap empty.\n- Writing a zero pushes electrons in.",
          "```bash\nsudo fstrim -av\nlsblk --discard\n```",
          "When you delete a file, the data often just sits there, and the computer marks the space as free.",
        ].join("\n\n"),
      },
    ],
  },
];

// The whole thing: select words, reply, add, point at a highlight, send.
function LiveStory() {
  const replies = useReplies("storyboard");
  const [messages, setMessages] = useState(THREAD);
  function send() {
    const text = formatReplies(replies.take());
    if (text) {
      setMessages((current) => [
        ...current,
        {
          id: `sent-${current.length}`,
          role: "user",
          parts: [{ type: "text", text }],
        },
      ]);
    }
  }
  return (
    <div className="flex h-160 flex-col">
      <MessageList
        messages={messages}
        streamingId={null}
        submitted={false}
        reply={{ replies, onSend: send, sendBlocked: false }}
      />
      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <ReplyDockSlot replies={replies} onSend={send}>
          <ReplyChips
            replies={replies.items}
            onOpen={(id) => replies.open(id, { reveal: true })}
            onRemove={replies.remove}
            onPoint={replies.point}
          />
        </ReplyDockSlot>
      </div>
    </div>
  );
}

function EditorStory({ value: initial = "", fresh = true }) {
  const [value, setValue] = useState(initial);
  return (
    <div className="mx-auto w-96 max-w-full rounded-3xl bg-overlay p-1.5 shadow-overlay">
      <ReplyEditor
        value={value}
        fresh={fresh}
        onValueChange={setValue}
        onAdd={() => setValue("")}
        onDelete={() => setValue("")}
        onSend={() => setValue("")}
      />
    </div>
  );
}

function DockStory({ quote }: { quote: string }) {
  const [value, setValue] = useState("");
  return (
    <div className="mx-auto max-w-sm">
      <ReplyDock
        quote={quote}
        value={value}
        fresh
        onValueChange={setValue}
        onAdd={() => setValue("")}
        onDelete={() => setValue("")}
        onSend={() => setValue("")}
        onClose={() => setValue("")}
      />
    </div>
  );
}

function ChipsStory({ texts }: { texts: string[] }) {
  const [replies, setReplies] = useState(
    texts.map((text, index) => ({ id: String(index), text })),
  );
  return (
    <div className="mx-auto max-w-3xl rounded-2xl bg-field pb-3">
      <ReplyChips
        replies={replies}
        onOpen={() => undefined}
        onPoint={() => undefined}
        onRemove={(id) =>
          setReplies((current) => current.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}

const LONG =
  "Could you explain this again without the electrons, for someone who has never opened a computer?";

export const stories: StoryFile = {
  description:
    "Replying to a passage: select words of the conversation, write a reply beside them, then send it or add it to the message. Added replies wait in the composer and highlight their passages.",
  layout: "padded",
  stories: [
    {
      name: "In a conversation",
      description:
        "Select words to reply. On a phone the field takes the composer's place.",
      render: LiveStory,
    },
    { name: "New reply", render: () => <EditorStory /> },
    {
      name: "Added reply",
      render: () => <EditorStory fresh={false} value="Why one?" />,
    },
    {
      name: "Long reply",
      render: () => (
        <EditorStory value={Array.from({ length: 6 }, () => LONG).join("\n")} />
      ),
    },
    {
      name: "On a phone",
      render: () => (
        <DockStory quote="An erased cell actually reads as a one. So a blank drive is basically all ones. When you write data, the drive flips some of those cells to zeros." />
      ),
    },
    {
      name: "Waiting in the composer",
      render: () => (
        <ChipsStory texts={["Why one?", "Can someone recover it?"]} />
      ),
    },
    {
      name: "Worst case",
      description: "Many replies, long, unbreakable, one letter, Bengali.",
      render: () => (
        <ChipsStory
          texts={[
            LONG,
            "?",
            "https://example.com/a/very/long/address/without/any/break/in/it",
            "মুছে ফেলা ফাইল কি ফেরত আনা যায়?",
            ...Array.from({ length: 12 }, (_, index) => `Reply ${index + 1}`),
          ]}
        />
      ),
    },
  ],
};
