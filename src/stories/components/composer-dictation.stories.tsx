import { useState } from "react";
import { Composer, type ComposerDictation } from "@/components/chat/composer";
import type {
  DictationAlert,
  DictationPreview,
} from "@/components/chat/use-dictation";
import type { StoryFile } from "@/components/storyboard/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { DictationClient } from "@/lib/dictation/client";
import { openMockStream } from "@/lib/dictation/mock-stream";
import type { DictationSession } from "@/lib/dictation/protocol";
import { type DictationView, dictationView } from "@/lib/dictation/splice";
import {
  STORY_MICROPHONES,
  storyMicrophoneStream,
} from "@/stories/fixtures/microphones";
import { useSampleMicrophone } from "@/stories/sample-microphone";

/*
 * The chat composer's live dictation. "Dictate" is the real flow (the
 * dictation hook, the PCM worklet, the scripted multilingual transcript)
 * with a sample voice in place of the microphone and no network; the rest
 * show one state each without a microphone.
 */

const MOCK_SESSION: DictationSession = {
  id: "story-session",
  mode: "mock",
  maxSeconds: 600,
};

function storyClient(failAt?: number): DictationClient {
  return {
    open: () =>
      new Promise((resolve) => setTimeout(() => resolve(MOCK_SESSION), 250)),
    close: () => Promise.resolve(),
    connect: (_session, events) => openMockStream({ failAt }, events),
  };
}

function Frame({
  value: initialValue = "",
  dictation,
}: {
  value?: string;
  dictation: ComposerDictation;
}) {
  const [value, setValue] = useState(initialValue);
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-6", effort: "medium" });
  return (
    <div className="mx-auto w-full max-w-3xl pt-12">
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
        connection={{ status: "connected" }}
        footer="AI can make mistakes. Check important information."
        dictation={dictation}
      />
    </div>
  );
}

function LiveStory({ value, failAt }: { value?: string; failAt?: number }) {
  const microphone = useSampleMicrophone(9, 8);
  const [client] = useState(() => storyClient(failAt));
  return (
    <Frame
      value={value}
      dictation={{
        client,
        getStream: microphone.getStream,
        devices: STORY_MICROPHONES,
      }}
    />
  );
}

const IDLE_CLIENT = storyClient();

function Preview({
  value = "",
  preview,
}: {
  value?: string;
  preview: DictationPreview;
}) {
  return (
    <Frame
      value={value}
      dictation={{
        client: IDLE_CLIENT,
        preview,
        devices: STORY_MICROPHONES,
        getStream: storyMicrophoneStream,
      }}
    />
  );
}

/** A field mid-dictation: `before` + settled + provisional + `after`. */
function view(
  before: string,
  final: string,
  interim: string,
  after = "",
): { value: string; view: DictationView } {
  const shown = dictationView(before, final, interim, after);
  return { value: shown.committed + shown.rest, view: shown };
}

const LISTENING = view(
  "",
  "Can you draft a short note to the team about Friday's launch?",
  " Y luego tradúcelo al",
);

const ALERTS: { label: string; alert: DictationAlert }[] = [
  {
    label: "Out of credits",
    alert: {
      kind: "out-of-credits",
      title: "outOfCredits",
      reason: "outOfCredits",
      retryable: false,
    },
  },
  {
    label: "Rate limited",
    alert: {
      kind: "rate-limited",
      title: "rateLimited",
      reason: "rateLimited",
      retryAfter: 20,
      retryable: true,
    },
  },
  {
    label: "Connection lost",
    alert: {
      kind: "network",
      title: "stopped",
      reason: "connectionLost",
      retryable: true,
    },
  },
];

const LONG_RUN = "Pneumonoultramicroscopicsilicovolcanoconiosis".repeat(6);
const RTL = view(
  "",
  "مرحبا بالفريق، نحتاج إلى مراجعة الخطة",
  " ‏שלום לכולם, נדבר מחר",
);
const CJK_MIXED = view(
  "Notes: ",
  "明日の会議は十時からです。Then we switch to English mid-sentence 😀",
  " und dann auf Deutsch 🎉🇩🇪",
);
const FULL_FIELD = view(
  Array.from(
    { length: 24 },
    (_, line) => `Line ${line + 1} of a long pasted draft.\n`,
  ).join(""),
  "And one more thing I want to add before sending",
  " is the budget for",
);

export const stories: StoryFile = {
  description:
    "Live dictation in the chat composer: words appear in the field as you speak (provisional ones lighter), in any language, and Stop leaves the caret after them. A sample voice and a scripted transcript stand in for the microphone and the provider.",
  layout: "padded",
  stories: [
    {
      name: "Dictate",
      description:
        "The real flow with a sample voice: tap the microphone (or ⌘/Ctrl+Shift+Space). Words arrive and get revised, English then Spanish and German; Stop, Escape (puts the text back) or Send (finishes, then sends). Pick another microphone from the chevron while dictating: it takes over without a new session.",
      render: () => <LiveStory />,
    },
    {
      name: "At the caret",
      description:
        "Click into the middle of the text, then dictate: the words go in at the caret with a space on each side, and a selection is replaced.",
      render: () => <LiveStory value="Dear team, — Thanks, Ada" />,
    },
    {
      name: "Idle",
      description:
        "The microphone sits before Send; its tooltip names the shortcut. The chevron beside it opens the microphone menu (devices, the default marked, a live input level); the choice is kept in this browser.",
      render: () => <Preview preview={{ status: "idle" }} />,
    },
    {
      name: "Requesting",
      description:
        "Waiting for the microphone (the browser may be asking): the button is pressed, nothing else changes.",
      render: () => (
        <Preview value="Summarise this" preview={{ status: "requesting" }} />
      ),
    },
    {
      name: "Listening",
      description:
        "Settled words in the field's ink, provisional ones lighter right after them. The toolbar's start becomes the recording bar; Stop takes the microphone's slot.",
      render: () => (
        <Preview
          value={LISTENING.value}
          preview={{ status: "recording", view: LISTENING.view }}
        />
      ),
    },
    {
      name: "Listening, nothing yet",
      render: () => (
        <Preview
          preview={{ status: "recording", view: view("", "", "").view }}
        />
      ),
    },
    {
      name: "Not hearing anything",
      description:
        "No word 3 seconds after the stream opened (only at the start): the pill gets a ring and a tip over the chevron points at the microphone menu. Speaking, opening the menu or a few seconds hide it.",
      render: () => (
        <Preview
          preview={{
            status: "recording",
            view: view("", "", "").view,
            nudge: true,
          }}
        />
      ),
    },
    {
      name: "Finishing",
      description: "Stop pressed: the last words are flushed, Stop spins.",
      render: () => (
        <Preview
          value={LISTENING.value}
          preview={{ status: "transcribing", view: LISTENING.view }}
        />
      ),
    },
    {
      name: "Microphone off",
      render: () => <Preview preview={{ status: "denied" }} />,
    },
    {
      name: "No speech",
      render: () => <Preview preview={{ status: "no-speech" }} />,
    },
    {
      name: "No microphone",
      render: () => <Preview preview={{ status: "unavailable" }} />,
    },
    {
      name: "Refused and broken",
      description:
        "A session the server refused (credits, rate limit) and a stream that broke, shown as the chat shows a refused message.",
      render: () => (
        <div className="flex flex-col gap-8">
          {ALERTS.map(({ label, alert }) => (
            <Preview
              key={label}
              value="What I said before"
              preview={{ status: "idle", alert }}
            />
          ))}
        </div>
      ),
    },
    {
      name: "Connection drops",
      description:
        "The real flow, with the stream failing after two seconds: the settled words stay.",
      render: () => <LiveStory failAt={2000} />,
    },
    {
      name: "Worst case: unbroken run",
      render: () => {
        const shown = view("Word: ", "", LONG_RUN);
        return (
          <Preview
            value={shown.value}
            preview={{ status: "recording", view: shown.view }}
          />
        );
      },
    },
    {
      name: "Worst case: Arabic and Hebrew",
      render: () => (
        <Preview
          value={RTL.value}
          preview={{ status: "recording", view: RTL.view }}
        />
      ),
    },
    {
      name: "Worst case: CJK, emoji, mixed",
      render: () => (
        <Preview
          value={CJK_MIXED.value}
          preview={{ status: "recording", view: CJK_MIXED.view }}
        />
      ),
    },
    {
      name: "Worst case: full field",
      description:
        "Already at the field's maximum height: the live words stay in view at the bottom.",
      render: () => (
        <Preview
          value={FULL_FIELD.value}
          preview={{ status: "recording", view: FULL_FIELD.view }}
        />
      ),
    },
  ],
};
