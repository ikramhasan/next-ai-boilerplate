import { useState } from "react";
import { UserTurn } from "@/components/chat/user-turn";
import type { StoryFile } from "@/components/storyboard/types";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import { ATTACHMENT_THREAD } from "@/stories/fixtures/chat-fixtures";

function text(id: string, value: string): ChatUIMessage {
  return { id, role: "user", parts: [{ type: "text", text: value }] };
}

const SHORT = text("u1", "Make the names shorter, one word each");

const LONG = text(
  "u2",
  "Rewrite the onboarding email so it sounds less like a bank. Keep the three steps, but cut the intro to one line, drop the legal footer (it is in the linked page anyway) and end with one clear button.\n\nAlso: the subject line should be under 40 characters and must not start with “Welcome”.",
);

const WORST = text(
  "u3",
  "https://example.com/a/very/long/path/without/any/spaces/that/would/break/a/narrow/bubble/if/it/did/not/wrap/correctly/0123456789abcdef 🧪🧪🧪 সংক্ষিপ্ত নাম দাও, প্রতিটি এক শব্দে",
);

const [WITH_FILES] = ATTACHMENT_THREAD as [ChatUIMessage];

/** Versions as the chat keeps them: switching shows another sibling. */
function Versions() {
  const versions = [
    SHORT,
    text("u1b", "Make the names shorter, one word each, as a table"),
  ];
  const [index, setIndex] = useState(1);
  const current = versions[index] ?? SHORT;
  return (
    <UserTurn
      key={current.id}
      message={current}
      branch={{ index, count: versions.length, onIndexChange: setIndex }}
      onEdit={() => undefined}
    />
  );
}

export const stories: StoryFile = {
  description:
    "A user message in the owner's chat: copy and edit under the bubble, and the versions once it was edited. Editing replaces the bubble with a field; sending makes a new version and answers it.",
  layout: "padded",
  stories: [
    {
      name: "Default",
      render: () => <UserTurn message={SHORT} onEdit={() => undefined} />,
    },
    {
      name: "Editing",
      description:
        "Enter sends, Shift+Enter adds a line, Escape cancels. Send waits for a change.",
      render: () => (
        <UserTurn message={LONG} onEdit={() => undefined} defaultEditing />
      ),
    },
    {
      name: "Versions",
      description: "After an edit: ‹ 2/2 › switches between the versions.",
      render: () => <Versions />,
    },
    {
      name: "With files",
      description: "Files stay as they were; only the text is edited.",
      render: () => (
        <UserTurn
          message={WITH_FILES}
          onEdit={() => undefined}
          defaultEditing
        />
      ),
    },
    {
      name: "Blocked",
      description: "An answer is being written: edit waits.",
      render: () => (
        <UserTurn message={SHORT} onEdit={() => undefined} blocked />
      ),
    },
    {
      name: "Refused",
      description:
        "The server refused the edit: the text is back in the editor, with the reason.",
      render: () => (
        <UserTurn
          message={SHORT}
          onEdit={() => undefined}
          refusal={{
            edit: { messageId: SHORT.id, text: "Make the names shorter" },
            error: { kind: "rate-limited", reason: "rateLimited" },
          }}
        />
      ),
    },
    {
      name: "Read-only",
      description: "An admin's view: copy and the versions, no edit.",
      render: () => (
        <UserTurn
          message={SHORT}
          branch={{ index: 0, count: 3, onIndexChange: () => undefined }}
        />
      ),
    },
    {
      name: "Worst case",
      description:
        "An unbroken URL, emoji and Bengali, in view and in the editor.",
      render: () => (
        <div className="flex flex-col gap-8">
          <UserTurn message={WORST} onEdit={() => undefined} />
          <UserTurn message={WORST} onEdit={() => undefined} defaultEditing />
        </div>
      ),
    },
  ],
};
