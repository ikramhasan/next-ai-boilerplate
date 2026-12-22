import { useState } from "react";
import { Composer } from "@/components/chat/composer";
import { ModelPicker } from "@/components/chat/model-picker";
import type { StoryFile } from "@/components/storyboard/types";
import { toast } from "@/components/ui/toast";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { ToolPermissionMode } from "@/lib/connections/types";
import { later } from "@/stories/pages/auth-story-helpers";

/*
 * The permission mode inside the composer's model picker, under Effort:
 * ask before acting (the default) or act without asking ("Bypass"). Open
 * the model picker to switch; Bypass asks for confirmation, Ask is
 * immediate. While Bypass is on, the model picker's trigger is tinted as a
 * caution. "Saving" shows the spinner a save shows; "Save fails" puts the
 * mode back with the toast.
 */

const CONNECTED = { status: "connected" } as const;

function InComposer({
  initial,
  saving = false,
  fails = false,
}: {
  initial: ToolPermissionMode | null;
  saving?: boolean;
  fails?: boolean;
}) {
  const [mode, setMode] = useState(initial);
  const [pending, setPending] = useState(saving);
  const [value, setValue] = useState("");
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-6", effort: "medium" });
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-end px-4 pb-6">
      <Composer
        value={value}
        onValueChange={setValue}
        onSubmit={() => setValue("")}
        onStop={() => undefined}
        status="ready"
        attachments={[]}
        onAddFiles={() => undefined}
        onRemoveAttachment={() => undefined}
        onRetryAttachment={() => undefined}
        queue={[]}
        onRemoveQueued={() => undefined}
        onEditQueued={() => undefined}
        model={selection.model}
        effort={selection.effort}
        onModelChange={setSelection}
        permission={{
          mode,
          saving: pending,
          onChange: (next) => {
            const previous = mode;
            setMode(next);
            setPending(true);
            later(null).then(() => {
              setPending(false);
              if (fails) {
                setMode(previous);
                toast.add({
                  title: "Your choice wasn't saved",
                  description: "Too many attempts. Try again in a few minutes.",
                  type: "error",
                });
              }
            });
          },
        }}
        connection={CONNECTED}
        footer="AI can make mistakes. Check important information."
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Whether the assistant asks before acting, inside the composer's model picker. The same choice as Settings → Permissions, saved for every chat.",
  layout: "fullscreen",
  stories: [
    { name: "Ask", render: () => <InComposer initial="ask" /> },
    { name: "Bypass", render: () => <InComposer initial="bypass" /> },
    {
      name: "Saving",
      description: "A change on its way to the account.",
      render: () => <InComposer initial="bypass" saving />,
    },
    {
      name: "Not known yet",
      description: "A neutral box in the model picker, never the wrong mode.",
      render: () => <InComposer initial={null} />,
    },
    {
      name: "Save fails",
      description: "Pick the other mode: it reverts and the toast says why.",
      render: () => <InComposer initial="ask" fails />,
    },
    {
      name: "Trigger alone",
      layout: "centered",
      render: () => (
        <div className="flex items-center gap-3">
          {(["ask", "bypass"] as const).map((mode) => (
            <ModelPicker
              key={mode}
              model="claude-opus-5-6"
              effort="medium"
              onChange={() => undefined}
              permission={{ mode, saving: false, onChange: () => undefined }}
            />
          ))}
          <ModelPicker
            model="claude-opus-5-6"
            effort="medium"
            onChange={() => undefined}
            permission={{
              mode: "bypass",
              saving: true,
              onChange: () => undefined,
            }}
          />
        </div>
      ),
    },
  ],
};
