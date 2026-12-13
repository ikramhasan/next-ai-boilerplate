import { Mic, MicOff, Square, Volume2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  VoiceVisualizer,
  type VoiceVisualizerState,
} from "@/components/ui/voice-visualizer";
import { playSampleVoice } from "@/stories/sample-voice";

// A speech-like level (0..1): syllables at ~5Hz under a slower phrase swell,
// updated every 50ms like a voice SDK's volume callback.
function speechLevel(time: number) {
  return (
    (Math.max(0, Math.sin(time / 900) + 0.35) / 1.35) *
    Math.max(0, Math.sin(time / 95)) ** 1.5
  );
}

function useSpeechLevel(active = true) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!active) {
      return;
    }
    const interval = setInterval(
      () => setLevel(speechLevel(performance.now())),
      50,
    );
    return () => {
      clearInterval(interval);
      setLevel(0);
    };
  }, [active]);
  return level;
}

function formatElapsed(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const SESSION: Record<
  Exclude<VoiceVisualizerState, "idle">,
  { duration: number; next: VoiceVisualizerState }
> = {
  connecting: { duration: 1200, next: "listening" },
  listening: { duration: 3200, next: "thinking" },
  thinking: { duration: 1600, next: "speaking" },
  speaking: { duration: 4400, next: "listening" },
};

const SESSION_LABELS: Record<VoiceVisualizerState, string> = {
  idle: "Ready",
  connecting: "Connecting",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

// The agent's voice is a little louder than the user's microphone.
function SessionVisualizer({
  state,
  isMuted,
}: {
  state: VoiceVisualizerState;
  isMuted: boolean;
}) {
  const talking = state === "listening" || state === "speaking";
  const level = useSpeechLevel(talking) * (state === "speaking" ? 1 : 0.75);
  return <VoiceVisualizer state={state} level={level} isDisabled={isMuted} />;
}

// A voice bar that walks through a session: connecting, then listening,
// thinking and speaking in turn until it's ended.
function UsageStory() {
  const [state, setState] = useState<VoiceVisualizerState>("connecting");
  const [isMuted, setIsMuted] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const inSession = state !== "idle";

  useEffect(() => {
    if (state === "idle") {
      return;
    }
    const { duration, next } = SESSION[state];
    const timeout = setTimeout(() => setState(next), duration);
    return () => clearTimeout(timeout);
  }, [state]);

  useEffect(() => {
    if (!inSession) {
      return;
    }
    const interval = setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => clearInterval(interval);
  }, [inSession]);

  return (
    <div className="flex w-xs max-w-full items-center gap-4 rounded-full bg-surface py-2 ps-5 pe-2 shadow-surface">
      <SessionVisualizer state={state} isMuted={isMuted} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          {isMuted ? "Muted" : SESSION_LABELS[state]}
          {state === "speaking" && !isMuted ? (
            <Volume2
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          ) : null}
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {formatElapsed(elapsed)}
        </span>
      </div>
      {inSession ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Mute"
          aria-pressed={isMuted}
          className="shrink-0"
          onClick={() => setIsMuted((value) => !value)}
        >
          {isMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
        </Button>
      ) : null}
      <Button
        variant={inSession ? "tertiary" : "default"}
        size="icon"
        aria-label={inSession ? "End voice chat" : "Start voice chat"}
        className="shrink-0"
        onClick={() => {
          setIsMuted(false);
          setElapsed(0);
          setState(inSession ? "idle" : "connecting");
        }}
      >
        {inSession ? (
          <Square className="size-4 fill-current" />
        ) : (
          <Mic className="size-4" />
        )}
      </Button>
    </div>
  );
}

type SampleVoice = ReturnType<typeof playSampleVoice>;

// A generated voice streams into the visualizer like a microphone would.
function PlaySampleStory() {
  const [sample, setSample] = useState<SampleVoice | null>(null);

  useEffect(() => {
    if (!sample) {
      return;
    }
    let current = true;
    void sample.ended.then(() => {
      if (current) {
        setSample(null);
      }
    });
    return () => {
      current = false;
      sample.stop();
    };
  }, [sample]);

  return (
    <div className="flex w-xs max-w-full flex-col items-center gap-5">
      <VoiceVisualizer
        size="lg"
        state={sample ? "listening" : "idle"}
        stream={sample?.stream ?? null}
      />
      <div className="flex w-full flex-col items-center gap-2">
        <Button
          variant={sample ? "tertiary" : "default"}
          size="icon"
          aria-label={sample ? "Stop" : "Start talking"}
          onClick={() =>
            setSample(
              sample ? null : playSampleVoice({ seed: 3, audible: true }),
            )
          }
        >
          {sample ? (
            <Square className="size-4 fill-current" />
          ) : (
            <Mic className="size-4" />
          )}
        </Button>
        <p
          aria-live="polite"
          className="w-full text-center text-xs text-muted-foreground"
        >
          {sample ? "Listening" : "Tap the microphone to talk"}
        </p>
      </div>
    </div>
  );
}

const STATES: readonly VoiceVisualizerState[] = [
  "idle",
  "connecting",
  "listening",
  "thinking",
  "speaking",
];

function StateCard({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-surface p-3 shadow-surface">
      <div className="flex items-center justify-center">{children}</div>
      <code className="text-center text-xs text-muted-foreground">{label}</code>
    </div>
  );
}

function StatesStory() {
  const level = useSpeechLevel();
  return (
    <div className="grid w-full max-w-2xl grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
      {STATES.map((state) => (
        <StateCard key={state} label={state}>
          <VoiceVisualizer
            size="lg"
            state={state}
            level={state === "listening" ? level * 0.75 : level}
          />
        </StateCard>
      ))}
      <StateCard label="disabled">
        <VoiceVisualizer size="lg" state="speaking" level={level} isDisabled />
      </StateCard>
    </div>
  );
}

const SIZES = ["sm", "md", "lg"] as const;

function SizesStory() {
  const level = useSpeechLevel();
  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-8">
      <div className="flex h-9 items-center gap-2 rounded-full bg-default ps-3 pe-3.5">
        <VoiceVisualizer size="sm" state="speaking" level={level} />
        <span className="text-sm font-medium">Speaking</span>
        <span className="text-xs text-muted-foreground tabular-nums">0:17</span>
        <Volume2 aria-hidden className="size-4 text-muted-foreground" />
      </div>
      <div className="flex items-end justify-center gap-8">
        {SIZES.map((size) => (
          <div key={size} className="flex flex-col items-center gap-2">
            <VoiceVisualizer size={size} state="speaking" level={level} />
            <code className="text-xs text-muted-foreground">{size}</code>
          </div>
        ))}
      </div>
    </div>
  );
}

const COLORS = ["accent", "default", "current"] as const;

function ColorsStory() {
  const level = useSpeechLevel();
  return (
    <div className="grid w-full max-w-md grid-cols-3 gap-3">
      {COLORS.map((color) => (
        <div
          key={color}
          className={`flex flex-col items-center gap-3 rounded-2xl bg-surface px-2 py-4 shadow-surface ${color === "current" ? "text-success" : ""}`}
        >
          <VoiceVisualizer color={color} state="speaking" level={level} />
          <VoiceVisualizer color={color} state="thinking" />
          <code className="text-xs text-muted-foreground">{color}</code>
        </div>
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Agent state indicator for voice sessions, in the voice bar and the session panel. Pass a `stream` (a microphone from `getUserMedia`) or a `level` and the bars follow the voice; each state has its own motion.",
  stories: [
    {
      name: "Usage",
      description:
        "A voice bar walking through a session. Mute dims the bars to resting dots.",
      render: UsageStory,
    },
    {
      name: "Play sample",
      description:
        "Streams a generated voice into `stream`, so it needs no microphone access.",
      render: PlaySampleStory,
    },
    {
      name: "States",
      description:
        "The user's voice stays neutral while listening; thinking and speaking take the accent. `isDisabled` dims to resting dots and stops every motion.",
      render: StatesStory,
    },
    {
      name: "Sizes",
      description:
        "`sm` for the voice bar, `md` by default, and `lg` for the center of a panel.",
      render: SizesStory,
    },
    {
      name: "Colors",
      description:
        "`color` sets the ink for the agent's voice and thinking: `accent` (default), `default`, or `current`.",
      render: ColorsStory,
    },
  ],
};
