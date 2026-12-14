import { useState } from "react";
import { Composer, type QueuedPrompt } from "@/components/chat/composer";
import type { DraftAttachment } from "@/components/chat/use-draft-attachments";
import type { StoryFile } from "@/components/storyboard/types";
import type { PromptInputStatus } from "@/components/ui/prompt-input";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { ConnectionState } from "@/lib/chat-ui/chat-session";

const ATTACHMENTS: DraftAttachment[] = [
  {
    localId: "a",
    name: "Q3 board report.pdf",
    size: 2_413_002,
    mediaType: "application/pdf",
    previewUrl: null,
    state: "done",
    progress: 1,
  },
  {
    localId: "b",
    name: "revenue-by-plan-final-v2.png",
    size: 812_000,
    mediaType: "image/png",
    previewUrl: null,
    state: "uploading",
    progress: 0.42,
  },
  {
    localId: "c",
    name: "scan.pdf",
    size: 3_100_000,
    mediaType: "application/pdf",
    previewUrl: null,
    state: "error",
    progress: 0,
    error: "Password-protected PDFs can't be read.",
  },
  {
    localId: "d",
    name: "notes.docx",
    size: 12_000,
    mediaType: "application/msword",
    previewUrl: null,
    state: "error",
    progress: 0,
    error: "Only images (PNG, JPEG, GIF, WebP) and PDFs.",
    rejected: true,
  },
];

const QUEUE: QueuedPrompt[] = [
  { id: "q1", text: "And now as a table, please.", files: 0 },
  {
    id: "q2",
    text: "Then summarise the whole thing in three bullet points for the board, keeping the numbers exact and calling out the churn change.",
    files: 1,
  },
];

function Story({
  status = "ready",
  value: initialValue = "",
  attachments = [],
  queue = [],
  connection = { status: "connected" },
  context,
  stopping,
}: {
  status?: PromptInputStatus;
  value?: string;
  attachments?: DraftAttachment[];
  queue?: QueuedPrompt[];
  connection?: ConnectionState;
  context?: { used: number; limit: number };
  stopping?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const [items, setItems] = useState(attachments);
  const [queued, setQueued] = useState(queue);
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-5", effort: "medium" });
  return (
    <div className="mx-auto w-full max-w-3xl pt-12">
      <Composer
        value={value}
        onValueChange={setValue}
        onSubmit={() => setValue("")}
        onStop={() => undefined}
        status={status}
        stopping={stopping}
        attachments={items}
        onAddFiles={() => undefined}
        onRemoveAttachment={(id) =>
          setItems((current) => current.filter((item) => item.localId !== id))
        }
        onRetryAttachment={() => undefined}
        queue={queued}
        onRemoveQueued={(id) =>
          setQueued((current) => current.filter((item) => item.id !== id))
        }
        onEditQueued={() => undefined}
        model={selection.model}
        effort={selection.effort}
        onModelChange={setSelection}
        context={context}
        connection={connection}
        onReconnect={() => undefined}
        footer="AI can make mistakes. Check important information."
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The chat composer: attachments with upload states, the queue of messages typed while an answer streams, the model and effort picker, the context meter, send and stop, and the connection pill above it.",
  layout: "padded",
  stories: [
    { name: "Empty", render: () => <Story /> },
    {
      name: "Attachments",
      description: "Uploaded, uploading, failed (retry) and rejected files.",
      render: () => (
        <Story value="What do these say?" attachments={ATTACHMENTS} />
      ),
    },
    {
      name: "Streaming with a queue",
      render: () => (
        <Story
          status="streaming"
          queue={QUEUE}
          context={{ used: 184_000, limit: 1_000_000 }}
        />
      ),
    },
    {
      name: "Stopping",
      render: () => <Story status="streaming" stopping />,
    },
    {
      name: "Reconnecting",
      render: () => (
        <Story
          status="streaming"
          connection={{ status: "reconnecting", attempt: 3 }}
        />
      ),
    },
    {
      name: "Offline",
      render: () => (
        <Story status="streaming" connection={{ status: "offline" }} />
      ),
    },
    {
      name: "Finished while away",
      render: () => <Story connection={{ status: "completed-away" }} />,
    },
    {
      name: "Context almost full",
      render: () => <Story context={{ used: 968_000, limit: 1_000_000 }} />,
    },
    {
      name: "Long draft",
      render: () => (
        <Story
          value={Array.from(
            { length: 30 },
            (_, line) => `Line ${line + 1} of a long pasted draft.`,
          ).join("\n")}
        />
      ),
    },
  ],
};
