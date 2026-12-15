import { PaperclipIcon } from "lucide-react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Kbd } from "@/components/ui/kbd";
import {
  PromptInput,
  PromptInputAction,
  PromptInputContent,
  PromptInputSend,
  PromptInputShell,
  PromptInputTextarea,
  PromptInputToolbar,
  PromptInputToolbarEnd,
  PromptInputToolbarStart,
} from "@/components/ui/prompt-input";
import {
  SpeechInput,
  SpeechInputBar,
  SpeechInputCancelButton,
  type SpeechInputColor,
  SpeechInputConfirmButton,
  SpeechInputField,
  SpeechInputIdle,
  SpeechInputIndicator,
  SpeechInputLabel,
  type SpeechInputRecording,
  SpeechInputRetryButton,
  type SpeechInputState,
  SpeechInputStatus,
  SpeechInputTimer,
  SpeechInputTrigger,
} from "@/components/ui/speech-input";
import { Waveform } from "@/components/ui/waveform";
import { openMockStream } from "@/lib/dictation/mock-stream";
import { useSampleMicrophone } from "@/stories/sample-microphone";

/** A stand-in transcription service: resolves after a delay, honors abort. */
function transcribe(text: string, { signal }: SpeechInputRecording) {
  return new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => resolve(text), 1400);
    signal.addEventListener(
      "abort",
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

const TRANSCRIPTS = [
  "Summarize the Q4 design review notes and list open items.",
  "Draft a reply to the onboarding feedback thread.",
  "Compare the latency of our two embedding models.",
];

const NOTES = [
  "Ask legal to review the new data retention copy.",
  "Pair on the empty states for the usage dashboard.",
  "Send the model eval results to the team by Friday.",
];

function BarParts({ children }: { children?: ReactNode }) {
  return (
    <>
      <SpeechInputIndicator />
      <SpeechInputLabel>REC</SpeechInputLabel>
      {children ?? <SpeechInputTimer />}
      <SpeechInputStatus />
      <Waveform />
    </>
  );
}

function UsageStory() {
  const [value, setValue] = useState("");
  const [count, setCount] = useState(0);
  const microphone = useSampleMicrophone(3, 3);

  return (
    <PromptInput
      size="lg"
      value={value}
      onValueChange={setValue}
      onSubmit={() => setValue("")}
      className="w-[640px] max-w-full"
    >
      <SpeechInput
        variant="composer"
        getStream={microphone.getStream}
        onStatusChange={microphone.onStatusChange}
        onTranscribe={async (recording) => {
          const text = await transcribe(
            TRANSCRIPTS[count % TRANSCRIPTS.length] ?? "",
            recording,
          );
          setCount((current) => current + 1);
          setValue((current) => (current ? `${current} ${text}` : text));
        }}
      >
        {({ isActive, isRecording }) => (
          <PromptInputShell>
            <SpeechInputBar>
              <BarParts />
              <SpeechInputRetryButton />
            </SpeechInputBar>
            <SpeechInputField render={<PromptInputContent />}>
              <PromptInputTextarea placeholder="Ask anything" />
            </SpeechInputField>
            <PromptInputToolbar>
              <PromptInputToolbarStart>
                <PromptInputAction aria-label="Attach file" disabled={isActive}>
                  <PaperclipIcon />
                </PromptInputAction>
              </PromptInputToolbarStart>
              <PromptInputToolbarEnd>
                <SpeechInputTrigger />
                <SpeechInputCancelButton />
                <SpeechInputConfirmButton />
                {isRecording ? null : <PromptInputSend />}
              </PromptInputToolbarEnd>
            </PromptInputToolbar>
          </PromptInputShell>
        )}
      </SpeechInput>
    </PromptInput>
  );
}

// 100 ms of 16 kHz PCM16: the scripted transcript is clocked by audio.
const SILENT_CHUNK = new ArrayBuffer(3200);

/**
 * Streaming: `onStream` gets the open microphone; here a scripted
 * transcript (`openMockStream`) stands in for the provider, fed a chunk
 * every 100 ms. Final words go into the prompt as they settle; provisional
 * ones ride after them until the next response replaces them.
 */
function StreamingStory() {
  const [value, setValue] = useState("");
  const microphone = useSampleMicrophone(5, 6);

  return (
    <PromptInput
      size="lg"
      value={value}
      onValueChange={setValue}
      onSubmit={() => setValue("")}
      className="w-[640px] max-w-full"
    >
      <SpeechInput
        variant="composer"
        getStream={microphone.getStream}
        onStatusChange={microphone.onStatusChange}
        onStream={({ signal }) => {
          const before = value ? `${value} ` : "";
          const stream = openMockStream(
            {},
            {
              onTranscript: ({ final, interim }) =>
                setValue(before + final.trimStart() + interim),
              onError: () => undefined,
            },
          );
          const timer = window.setInterval(
            () => stream.sendAudio(SILENT_CHUNK),
            100,
          );
          signal.addEventListener("abort", () => {
            window.clearInterval(timer);
            stream.cancel();
            setValue(value);
          });
          return {
            finish: async () => {
              window.clearInterval(timer);
              await stream.finish();
            },
          };
        }}
      >
        <PromptInputShell>
          <SpeechInputField render={<PromptInputContent />}>
            <PromptInputTextarea placeholder="Tap the microphone and talk" />
          </SpeechInputField>
          <PromptInputToolbar>
            <div className="grid min-w-0 flex-1 items-center">
              <SpeechInputIdle render={<PromptInputToolbarStart />}>
                <PromptInputAction aria-label="Attach file">
                  <PaperclipIcon />
                </PromptInputAction>
              </SpeechInputIdle>
              <SpeechInputBar className="min-w-0 pe-1">
                <SpeechInputIndicator className="ms-2" />
                <SpeechInputTimer />
                <Waveform className="w-auto max-w-36 min-w-12 flex-1" />
                <SpeechInputStatus />
                <SpeechInputRetryButton />
                <SpeechInputCancelButton size="icon-sm" className="ms-auto" />
              </SpeechInputBar>
            </div>
            <PromptInputToolbarEnd>
              <SpeechInputTrigger />
              <SpeechInputConfirmButton variant="tertiary" />
              <PromptInputSend />
            </PromptInputToolbarEnd>
          </PromptInputToolbar>
        </PromptInputShell>
      </SpeechInput>
    </PromptInput>
  );
}

const STREAMING_STATES: { label: string; status: SpeechInputState }[] = [
  { label: "Idle", status: "idle" },
  { label: "Listening", status: "recording" },
  { label: "Finishing", status: "transcribing" },
  { label: "Denied", status: "denied" },
  { label: "No speech", status: "no-speech" },
];

function StreamingStatesStory() {
  return (
    <div className="flex w-[560px] max-w-full flex-col gap-6">
      {STREAMING_STATES.map((state) => (
        <div key={state.label} className="flex flex-col gap-2">
          <PreviewLevels>
            <PromptInput defaultValue="Draft a note to the team about">
              <SpeechInput
                variant="composer"
                status={state.status}
                onStream={() => ({ finish: () => undefined })}
              >
                <PromptInputShell>
                  <SpeechInputField render={<PromptInputContent />}>
                    <PromptInputTextarea />
                  </SpeechInputField>
                  <PromptInputToolbar>
                    <div className="grid min-w-0 flex-1 items-center">
                      <SpeechInputIdle render={<PromptInputToolbarStart />}>
                        <PromptInputAction aria-label="Attach file">
                          <PaperclipIcon />
                        </PromptInputAction>
                      </SpeechInputIdle>
                      <SpeechInputBar className="min-w-0 pe-1">
                        <SpeechInputIndicator className="ms-2" />
                        <SpeechInputTimer>0:07</SpeechInputTimer>
                        <Waveform className="w-auto max-w-36 min-w-12 flex-1" />
                        <SpeechInputStatus />
                        <SpeechInputRetryButton />
                        <SpeechInputCancelButton
                          size="icon-sm"
                          className="ms-auto"
                        />
                      </SpeechInputBar>
                    </div>
                    <PromptInputToolbarEnd>
                      <SpeechInputTrigger />
                      <SpeechInputConfirmButton variant="tertiary" />
                      <PromptInputSend />
                    </PromptInputToolbarEnd>
                  </PromptInputToolbar>
                </PromptInputShell>
              </SpeechInput>
            </PromptInput>
          </PreviewLevels>
          <span className="text-xs text-muted-foreground">{state.label}</span>
        </div>
      ))}
    </div>
  );
}

function CapsuleStory() {
  const [notes, setNotes] = useState([
    { id: 0, text: "Ship the onboarding checklist in January." },
    { id: 1, text: "Move the pricing review to Thursday." },
  ]);
  const microphone = useSampleMicrophone(7, 3);

  return (
    <div className="flex w-sm max-w-full flex-col items-center gap-8">
      <div className="flex w-full flex-col gap-3">
        <p className="text-sm font-medium">Design review</p>
        <ul className="flex flex-col gap-2">
          {notes.map((note) => (
            <li
              key={note.id}
              className="flex gap-2.5 text-sm text-muted-foreground transition-[opacity,translate] duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-1"
            >
              <span
                aria-hidden
                className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/40"
              />
              {note.text}
            </li>
          ))}
        </ul>
      </div>
      <SpeechInput
        silenceTimeout={4000}
        getStream={microphone.getStream}
        onStatusChange={microphone.onStatusChange}
        onTranscribe={async (recording) => {
          const id = notes.length;
          const text = await transcribe(
            NOTES[(id - 2) % NOTES.length] ?? "",
            recording,
          );
          setNotes((current) => [...current, { id, text }]);
        }}
      >
        <SpeechInputTrigger />
        <SpeechInputBar>
          <BarParts />
          <SpeechInputRetryButton />
          <SpeechInputCancelButton />
          <SpeechInputConfirmButton />
        </SpeechInputBar>
      </SpeechInput>
    </div>
  );
}

function isApple() {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

function HoldToTalkStory() {
  const hintId = useId();
  const [apple] = useState(isApple);
  const [messages, setMessages] = useState<{ id: number; text: string }[]>([]);
  const microphone = useSampleMicrophone(11, 6);

  return (
    <div className="flex w-sm max-w-full flex-col gap-4">
      <div className="flex h-40 flex-col justify-end gap-2 overflow-hidden mask-t-from-80% text-sm">
        <p className="max-w-[85%] self-start rounded-2xl bg-default px-3.5 py-2">
          Where should we start the design review?
        </p>
        {messages.map((message) => (
          <p
            key={message.id}
            className="max-w-[85%] self-end rounded-2xl bg-primary px-3.5 py-2 text-primary-foreground transition-[opacity,translate] duration-200 ease-out starting:opacity-0 motion-safe:starting:translate-y-1"
          >
            {message.text}
          </p>
        ))}
      </div>
      <SpeechInput
        variant="composer"
        mode="hold"
        getStream={microphone.getStream}
        onStatusChange={microphone.onStatusChange}
        onTranscribe={async (recording) => {
          const id = messages.length;
          const text = await transcribe(
            id % 2 === 0
              ? "Start with the onboarding flow, then the new composer."
              : "Then the settings page, it still uses the old tokens.",
            recording,
          );
          setMessages((current) => [...current, { id, text }]);
        }}
      >
        <div className="relative flex h-12 items-center gap-3 rounded-full bg-surface ps-4 pe-1.5 shadow-surface">
          <div className="grid min-w-0 flex-1 grid-cols-1">
            <SpeechInputBar>
              <BarParts />
            </SpeechInputBar>
            <SpeechInputField
              id={hintId}
              className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
            >
              <span className="truncate">Hold to talk</span>
              <Kbd aria-hidden className="shrink-0 pointer-coarse:hidden">
                {apple ? (
                  <abbr title="Command">⌘</abbr>
                ) : (
                  <abbr title="Control">Ctrl</abbr>
                )}
                <abbr title="Shift">⇧</abbr>
                <abbr title="Space">␣</abbr>
              </Kbd>
            </SpeechInputField>
          </div>
          <SpeechInputCancelButton />
          <SpeechInputTrigger
            shortcut="mod+shift+space"
            aria-describedby={hintId}
            className="shrink-0"
          />
        </div>
      </SpeechInput>
    </div>
  );
}

// A preview has no stream, so draw a fixed voice into its waveform's bars.
const PREVIEW_LEVELS = [
  0.1, 0.2, 0.51, 0.35, 0.7, 0.95, 0.75, 0.5, 0.45, 0.85, 1, 0.8, 0.45, 0.25,
  0.53, 0.95, 0.8, 0.47, 0.5, 0.75, 0.75, 0.4, 0.3, 0.68, 1, 0.85, 0.55,
];

function PreviewLevels({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) {
      return;
    }
    const write = () => {
      const bars = root.querySelectorAll<HTMLElement>(
        '[data-slot="waveform-bar"]',
      );
      bars.forEach((bar, index) => {
        const level = PREVIEW_LEVELS[index % PREVIEW_LEVELS.length] ?? 0;
        bar.style.setProperty("--_level", String(level));
      });
    };
    write();
    const observer = new MutationObserver(write);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
}

function Preview({
  status,
  color,
  className,
  disabled,
}: {
  status?: SpeechInputState;
  color?: SpeechInputColor;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <PreviewLevels>
      <SpeechInput
        status={status}
        color={color}
        disabled={disabled}
        className={className}
      >
        <SpeechInputTrigger />
        {disabled ? null : (
          <SpeechInputBar>
            <BarParts>
              <SpeechInputTimer>0:14</SpeechInputTimer>
            </BarParts>
            <SpeechInputRetryButton />
            <SpeechInputCancelButton />
            <SpeechInputConfirmButton />
          </SpeechInputBar>
        )}
      </SpeechInput>
    </PreviewLevels>
  );
}

const STATES: { label: string; status?: SpeechInputState }[] = [
  { label: "Recording", status: "recording" },
  { label: "Transcribing", status: "transcribing" },
  { label: "Denied", status: "denied" },
  { label: "No speech", status: "no-speech" },
  { label: "Unavailable", status: "unavailable" },
  { label: "Disabled" },
];

function StatesStory() {
  return (
    <div className="flex w-sm max-w-full flex-col items-center gap-6">
      {STATES.map((state) => (
        <div
          key={state.label}
          className="flex w-full flex-col items-center gap-2"
        >
          <Preview status={state.status} disabled={!state.status} />
          <span className="text-xs text-muted-foreground">{state.label}</span>
        </div>
      ))}
    </div>
  );
}

const COLORS: { color: SpeechInputColor; className?: string }[] = [
  { color: "accent" },
  { color: "default" },
  { color: "current", className: "text-success" },
];

function ColorsStory() {
  return (
    <div className="flex w-sm max-w-full flex-col items-center gap-6">
      {COLORS.map(({ color, className }) => (
        <div key={color} className="flex w-full flex-col items-center gap-2">
          <Preview status="recording" color={color} className={className} />
          <code className="font-mono text-xs text-muted-foreground">
            {color}
          </code>
        </div>
      ))}
    </div>
  );
}

// The real path: your microphone (it asks for permission), MediaRecorder, and
// the recorded clip handed to `onTranscribe`.
function MicrophoneStory() {
  const [clip, setClip] = useState<{
    url: string;
    type: string;
    size: number;
    duration: number;
  } | null>(null);

  useEffect(() => {
    if (!clip) {
      return;
    }
    return () => URL.revokeObjectURL(clip.url);
  }, [clip]);

  return (
    <div className="flex w-sm max-w-full flex-col items-center gap-6">
      <SpeechInput
        silenceTimeout={6000}
        maxDuration={30}
        onTranscribe={({ audio, duration }) => {
          setClip({
            url: URL.createObjectURL(audio),
            type: audio.type,
            size: audio.size,
            duration,
          });
        }}
      >
        <SpeechInputTrigger />
        <SpeechInputBar>
          <BarParts />
          <SpeechInputRetryButton />
          <SpeechInputCancelButton />
          <SpeechInputConfirmButton />
        </SpeechInputBar>
      </SpeechInput>
      {clip ? (
        <div className="flex w-full flex-col items-center gap-2">
          {/* biome-ignore lint/a11y/useMediaCaption: a just-recorded clip has no captions */}
          <audio controls src={clip.url} className="w-full" />
          <span className="text-xs text-muted-foreground tabular-nums">
            {`${clip.duration.toFixed(1)}s · ${(clip.size / 1024).toFixed(0)} KB · ${clip.type || "audio"}`}
          </span>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">
          Uses your microphone; the clip plays back here.
        </span>
      )}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Voice dictation for prompts, as a floating capsule or inside PromptInput. A sample voice stands in for the microphone, except in the Microphone story.",
  stories: [
    {
      name: "Usage",
      description:
        "Inside PromptInput, the bar takes the field's place while recording and the transcript lands in the prompt. Tap the microphone and a sample voice talks.",
      render: UsageStory,
    },
    {
      name: "Streaming",
      description:
        "With `onStream`, words arrive while you talk: the field stays in use and the recording controls take the toolbar's start (`SpeechInputIdle`), with Stop in the microphone's slot. A scripted transcript stands in for the provider.",
      render: StreamingStory,
    },
    {
      name: "Streaming states",
      description:
        "Idle, listening, finishing (the last words are flushed; Stop spins), and two notices, all in the toolbar row: nothing beside them moves.",
      render: StreamingStatesStory,
    },
    {
      name: "Capsule",
      description:
        "Outside PromptInput, the trigger opens into a floating capsule. `silenceTimeout` stops after a quiet stretch, counting down its last three seconds.",
      render: CapsuleStory,
    },
    {
      name: "Hold to talk",
      description:
        'With `mode="hold"`, the trigger records while pressed and confirms on release; releasing off it cancels. `shortcut` holds it from anywhere on the page.',
      render: HoldToTalkStory,
    },
    {
      name: "States",
      description:
        "`status` follows the recording; pass it to show a state without a microphone. Notices show the status and a Retry button.",
      render: StatesStory,
    },
    {
      name: "Colors",
      description:
        "`color` sets Confirm and the transcribing crest: accent (default), default, or current. The voice stays neutral.",
      render: ColorsStory,
    },
    {
      name: "Microphone",
      description:
        "The real path: your microphone, MediaRecorder, and the clip handed to `onTranscribe`. Without access it shows the denied or unavailable notice.",
      render: MicrophoneStory,
    },
  ],
};
