import { cn } from "cn";
import { Mic, MicOff, Pause, Play, Square } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import {
  Waveform,
  WaveformBars,
  WaveformPlayhead,
  WaveformPlayheadLabel,
} from "@/components/ui/waveform";
import { getAudioPeaks } from "@/lib/audio-peaks";
import {
  playSampleVoice,
  sampleVoiceBlob,
  sampleVoiceUrl,
} from "@/stories/sample-voice";

// Speech-like peaks for a 2:10 voice note: a syllable rhythm that drifts.
const SYLLABLES = [0.22, 0.45, 0.7, 0.48, 0.82, 0.38, 0.3];
const PEAKS = Array.from({ length: 70 }, (_, index) => {
  const base = SYLLABLES[index % SYLLABLES.length] ?? 0.4;
  const drift = Math.sin(index * 1.7) * 0.05;
  return Math.round(Math.min(0.9, Math.max(0.18, base + drift)) * 100) / 100;
});

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

function Pill({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center rounded-full bg-default px-4 py-2">
      {children}
    </div>
  );
}

function Labeled({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-4">
      <code
        className={cn(
          "shrink-0 text-xs text-muted-foreground",
          wide ? "w-14" : "w-6",
        )}
      >
        {label}
      </code>
      {children}
    </div>
  );
}

function UsageStory() {
  return (
    <div className="w-sm max-w-full">
      <Pill>
        <Waveform
          variant="static"
          duration={130}
          defaultValue={42}
          aria-label="Voice message"
        >
          <WaveformBars peaks={PEAKS} />
          <WaveformPlayhead>
            <WaveformPlayheadLabel />
          </WaveformPlayhead>
        </Waveform>
      </Pill>
    </div>
  );
}

type Phase = "idle" | "listening" | "processing";

const STATUS = {
  idle: "Tap the microphone to talk",
  listening: "Listening",
  muted: "Muted",
  processing: "Transcribing",
} as const;

function PlaySampleStory() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [muted, setMuted] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const sample = useRef<ReturnType<typeof playSampleVoice> | null>(null);

  // A finished take is "transcribed" for a moment, then the input rests.
  useEffect(() => {
    if (phase !== "processing") {
      return;
    }
    const timeout = setTimeout(() => setPhase("idle"), 2400);
    return () => clearTimeout(timeout);
  }, [phase]);

  useEffect(() => () => sample.current?.stop(), []);

  const stop = () => {
    sample.current?.stop();
    sample.current = null;
    setStream(null);
    setMuted(false);
    setPhase("processing");
  };

  const start = () => {
    const voice = playSampleVoice({ seconds: 8, seed: 4, audible: true });
    sample.current = voice;
    setStream(voice.stream);
    setPhase("listening");
    void voice.ended.then(() => {
      if (sample.current === voice) {
        stop();
      }
    });
  };

  const toggleMute = () => {
    const next = !muted;
    for (const track of stream?.getAudioTracks() ?? []) {
      track.enabled = !next;
    }
    setMuted(next);
  };

  const listening = phase === "listening";
  // Undefined lets the waveform derive listening or idle from the stream.
  const liveState = listening && muted ? "muted" : undefined;
  return (
    <div className="flex w-md max-w-full flex-col gap-2">
      <div className="flex items-center gap-3 rounded-full bg-default py-2 ps-4 pe-2">
        <Waveform
          stream={stream}
          state={phase === "processing" ? "processing" : liveState}
        />
        {listening && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="shrink-0 rounded-full"
            aria-label="Mute"
            aria-pressed={muted}
            onClick={toggleMute}
          >
            {muted ? <MicOff /> : <Mic />}
          </Button>
        )}
        <Button
          size="icon-sm"
          className="shrink-0 rounded-full"
          aria-label={listening ? "Stop" : "Start talking"}
          onClick={listening ? stop : start}
        >
          {listening ? <Square className="fill-current" /> : <Mic />}
        </Button>
      </div>
      <p aria-live="polite" className="px-4 text-xs text-muted-foreground">
        {STATUS[listening && muted ? "muted" : phase]}
      </p>
    </div>
  );
}

const CLIP_SECONDS = 12;

function PlaybackStory() {
  const audio = useRef<HTMLAudioElement>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [duration, setDuration] = useState(CLIP_SECONDS);
  const [value, setValue] = useState(0);
  const [playing, setPlaying] = useState(false);
  // While the playhead is dragged, the audio's own time updates wait.
  const seeking = useRef(false);

  // A hidden player for the clip, and its peaks decoded once, as you would
  // when it's uploaded.
  useEffect(() => {
    const url = sampleVoiceUrl({ seconds: CLIP_SECONDS, seed: 7 });
    const element = new Audio(url);
    element.preload = "auto";
    audio.current = element;
    const controller = new AbortController();
    const { signal } = controller;
    element.addEventListener(
      "loadedmetadata",
      () => setDuration(element.duration),
      { signal },
    );
    element.addEventListener(
      "timeupdate",
      () => {
        if (!seeking.current) {
          setValue(element.currentTime);
        }
      },
      { signal },
    );
    element.addEventListener("play", () => setPlaying(true), { signal });
    element.addEventListener("pause", () => setPlaying(false), { signal });
    element.addEventListener(
      "ended",
      () => {
        element.currentTime = 0;
        setValue(0);
      },
      { signal },
    );
    getAudioPeaks(sampleVoiceBlob({ seconds: CLIP_SECONDS, seed: 7 }), 120, {
      signal,
    })
      .then(setPeaks)
      .catch(() => setPeaks([]));
    return () => {
      controller.abort();
      element.pause();
      audio.current = null;
    };
  }, []);

  const toggle = () => {
    const element = audio.current;
    if (!element) {
      return;
    }
    if (element.paused) {
      void element.play();
    } else {
      element.pause();
    }
  };

  return (
    <div className="flex w-md max-w-full items-center gap-3 rounded-3xl bg-surface p-2 pe-4 shadow-surface">
      <Button
        size="icon-sm"
        className="shrink-0 rounded-full"
        aria-label={playing ? "Pause" : "Play"}
        onClick={toggle}
      >
        {playing ? (
          <Pause className="fill-current" />
        ) : (
          <Play className="fill-current" />
        )}
      </Button>
      <Waveform
        variant="static"
        aria-label="Voice message"
        duration={duration}
        value={value}
        playing={playing}
        onChange={(next) => {
          seeking.current = true;
          setValue(next);
        }}
        onChangeEnd={(next) => {
          seeking.current = false;
          if (audio.current) {
            audio.current.currentTime = next;
          }
          setValue(next);
        }}
      >
        <WaveformBars peaks={peaks} />
        <WaveformPlayhead>
          <WaveformPlayheadLabel />
        </WaveformPlayhead>
      </Waveform>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        <span className="text-foreground">{formatTime(value)}</span> /{" "}
        {formatTime(duration)}
      </span>
    </div>
  );
}

function StatesStory() {
  const cell = (label: string, waveform: ReactNode) => (
    <div className="flex flex-col gap-2">
      <Pill>{waveform}</Pill>
      <code className="text-xs text-muted-foreground">{label}</code>
    </div>
  );
  const clip = { variant: "static", duration: 130, defaultValue: 58 } as const;
  return (
    <div className="grid w-full max-w-3xl grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2">
      {cell("live · idle", <Waveform state="idle" />)}
      {cell("live · processing", <Waveform state="processing" />)}
      {cell("live · muted", <Waveform state="muted" />)}
      {cell(
        "static · playing",
        <Waveform {...clip} aria-label="Voice message, playing">
          <WaveformBars peaks={PEAKS} />
          <WaveformPlayhead>
            <WaveformPlayheadLabel />
          </WaveformPlayhead>
        </Waveform>,
      )}
      {cell(
        "static · scrubbing",
        <Waveform
          {...clip}
          state="scrubbing"
          aria-label="Voice message, scrubbing"
        >
          <WaveformBars peaks={PEAKS} />
          <WaveformPlayhead>
            <WaveformPlayheadLabel />
          </WaveformPlayhead>
        </Waveform>,
      )}
      {cell(
        "disabled",
        <Waveform {...clip} disabled aria-label="Voice message, disabled">
          <WaveformBars peaks={PEAKS} />
          <WaveformPlayhead />
        </Waveform>,
      )}
    </div>
  );
}

function SizesStory() {
  return (
    <div className="flex w-sm max-w-full flex-col gap-6">
      {(["sm", "md", "lg"] as const).map((size) => (
        <Labeled key={size} label={size}>
          <Waveform
            variant="static"
            size={size}
            duration={130}
            defaultValue={42}
            aria-label={`Voice message, ${size}`}
          >
            <WaveformBars peaks={PEAKS} />
            <WaveformPlayhead />
          </Waveform>
        </Labeled>
      ))}
    </div>
  );
}

function ColorsStory() {
  return (
    <div className="flex w-sm max-w-full flex-col gap-6">
      {(["accent", "default", "current"] as const).map((color) => (
        <Labeled key={color} label={color} wide>
          <Waveform
            variant="static"
            color={color}
            duration={130}
            defaultValue={42}
            aria-label={`Voice message, ${color}`}
            className={color === "current" ? "text-success" : undefined}
          >
            <WaveformBars peaks={PEAKS} />
            <WaveformPlayhead />
          </Waveform>
        </Labeled>
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    'Audio bars for live microphone input and recorded voice clips. Pass a `stream` for a live level, or `variant="static"` with peaks for a clip people can seek through.',
  stories: [
    { name: "Usage", render: UsageStory },
    {
      name: "Play sample",
      description:
        "Pass a stream, such as a microphone from getUserMedia, and the bars follow the voice. This streams a sample voice, so it needs no microphone.",
      render: PlaySampleStory,
    },
    {
      name: "Playback",
      description:
        "A recorded clip: peaks from getAudioPeaks, with duration, value, and playing kept in sync with the audio, which seeks in onChangeEnd.",
      render: PlaybackStory,
    },
    {
      name: "States",
      description:
        "state follows stream, duration, and dragging; pass it to override, such as processing while transcribing. disabled draws dimmed dots.",
      layout: "padded",
      render: StatesStory,
    },
    {
      name: "Sizes",
      description: "size sets the height: sm (24px), md (32px), or lg (40px).",
      render: SizesStory,
    },
    {
      name: "Colors",
      description:
        "color sets the played bars, the playhead, and the processing crest: accent, default, or current.",
      render: ColorsStory,
    },
  ],
};
