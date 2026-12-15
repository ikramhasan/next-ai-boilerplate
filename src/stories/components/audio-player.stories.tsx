import { DownloadIcon, EllipsisIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  AudioPlayer,
  AudioPlayerActions,
  AudioPlayerControls,
  AudioPlayerDescription,
  AudioPlayerError,
  AudioPlayerMeta,
  AudioPlayerPlayButton,
  AudioPlayerSpeedButton,
  AudioPlayerTime,
  AudioPlayerTitle,
  AudioPlayerVolumeButton,
} from "@/components/ui/audio-player";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import {
  Waveform,
  WaveformBars,
  WaveformPlayhead,
  WaveformPlayheadLabel,
} from "@/components/ui/waveform";
import { getAudioPeaks } from "@/lib/audio-peaks";
import { sampleVoiceBlob, sampleVoiceUrl } from "@/stories/sample-voice";

// Fails to decode without any network request, for the error story.
const BROKEN_AUDIO = "data:audio/wav;base64,bm90IGF1ZGlv";

/**
 * A generated voice clip and its peaks (decoded once, as an app would store
 * them). Created after mount: the storyboard server-renders stories too.
 */
function useVoice(seconds: number, seed: number) {
  const [src, setSrc] = useState<string>();
  const [peaks, setPeaks] = useState<number[]>([]);
  useEffect(() => {
    const url = sampleVoiceUrl({ seconds, seed });
    setSrc(url);
    const controller = new AbortController();
    getAudioPeaks(sampleVoiceBlob({ seconds, seed }), 96, {
      signal: controller.signal,
    })
      .then(setPeaks)
      .catch(() => {
        // Aborted on unmount.
      });
    return () => controller.abort();
  }, [seconds, seed]);
  return { src, peaks, duration: seconds };
}

function PlayerWaveform({ peaks }: { peaks: readonly number[] }) {
  return (
    <Waveform>
      <WaveformBars peaks={peaks} />
      <WaveformPlayhead>
        <WaveformPlayheadLabel />
      </WaveformPlayhead>
    </Waveform>
  );
}

function CardActions() {
  return (
    <AudioPlayerActions>
      <Button variant="ghost" size="icon-sm" aria-label="Download">
        <DownloadIcon />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="More">
        <EllipsisIcon />
      </Button>
    </AudioPlayerActions>
  );
}

function SummaryCard({
  src,
  peaks,
  disabled,
  children,
}: {
  src: string | undefined;
  peaks: readonly number[];
  disabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <AudioPlayer
      src={src}
      duration={12}
      disabled={disabled}
      aria-label="Q4 Design Review · Summary"
      mediaMetadata={{
        title: "Q4 Design Review · Summary",
        artist: "Assistant",
      }}
      className="max-w-xl"
    >
      <AudioPlayerMeta>
        <AudioPlayerTitle>Q4 Design Review · Summary</AudioPlayerTitle>
        <AudioPlayerDescription>Assistant · 0:12</AudioPlayerDescription>
        <CardActions />
      </AudioPlayerMeta>
      <AudioPlayerControls>
        <AudioPlayerPlayButton />
        <PlayerWaveform peaks={peaks} />
        <AudioPlayerTime />
        <AudioPlayerSpeedButton />
        <AudioPlayerVolumeButton />
      </AudioPlayerControls>
      {children}
    </AudioPlayer>
  );
}

function UsageStory() {
  const voice = useVoice(12, 1);
  return <SummaryCard src={voice.src} peaks={voice.peaks} />;
}

function CompactStory() {
  const voice = useVoice(12, 2);
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Bubble align="end">
        <BubbleContent>Can you send the review summary as audio?</BubbleContent>
      </Bubble>
      <AudioPlayer
        variant="compact"
        src={voice.src}
        duration={voice.duration}
        aria-label="Review summary"
        className="self-start"
      >
        <AudioPlayerPlayButton />
        <PlayerWaveform peaks={voice.peaks} />
        <AudioPlayerTime />
        <AudioPlayerSpeedButton />
      </AudioPlayer>
    </div>
  );
}

function VoiceMessage({
  seconds,
  seed,
  from,
  mine = false,
}: {
  seconds: number;
  seed: number;
  from: string;
  mine?: boolean;
}) {
  const voice = useVoice(seconds, seed);
  return (
    <AudioPlayer
      variant="compact"
      color={mine ? "current" : "accent"}
      src={voice.src}
      duration={voice.duration}
      aria-label={`Voice message from ${from}`}
      className={
        mine ? "bg-primary text-primary-foreground shadow-none" : undefined
      }
    >
      <AudioPlayerPlayButton variant="tertiary" />
      <PlayerWaveform peaks={voice.peaks} />
      <AudioPlayerTime />
    </AudioPlayer>
  );
}

function Sender({
  name,
  initials,
  children,
}: {
  name: string;
  initials: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 pe-11">
      <Avatar size="sm">
        <AvatarFallback>{initials}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="px-3 text-xs text-muted-foreground">{name}</span>
        {children}
      </div>
    </div>
  );
}

function MultiplePlayersStory() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <p className="text-center text-xs text-muted-foreground">
        <span className="font-medium">Today</span> 9:41
      </p>
      <Sender name="Maya Chen" initials="MC">
        <VoiceMessage seconds={18} seed={3} from="Maya Chen" />
        <VoiceMessage seconds={42} seed={4} from="Maya Chen" />
      </Sender>
      <div className="flex flex-col items-end gap-1 ps-11">
        <VoiceMessage seconds={4} seed={5} from="you" mine />
        <VoiceMessage seconds={12} seed={6} from="you" mine />
      </div>
      <Sender name="Leo Park" initials="LP">
        <VoiceMessage seconds={27} seed={7} from="Leo Park" />
      </Sender>
    </div>
  );
}

function ShortClipStory() {
  const voice = useVoice(3, 8);
  return (
    <AudioPlayer
      variant="compact"
      src={voice.src}
      duration={voice.duration}
      aria-label="Voice message"
      className="[--audio-player-waveform-width:var(--audio-player-waveform-min-width)]"
    >
      <AudioPlayerPlayButton />
      <PlayerWaveform peaks={voice.peaks} />
      <AudioPlayerTime />
      <AudioPlayerSpeedButton />
    </AudioPlayer>
  );
}

function ErrorStory() {
  return (
    <SummaryCard src={BROKEN_AUDIO} peaks={[]}>
      <AudioPlayerError />
    </SummaryCard>
  );
}

function DisabledStory() {
  const voice = useVoice(12, 1);
  return <SummaryCard src={voice.src} peaks={voice.peaks} disabled />;
}

function ColorsStory() {
  const voice = useVoice(12, 9);
  const colors = [
    { color: "accent", className: undefined },
    { color: "default", className: undefined },
    { color: "current", className: "text-success" },
  ] as const;
  return (
    <div className="grid grid-cols-[auto_auto] items-center gap-x-4 gap-y-3">
      {colors.map(({ color, className }) => (
        <div key={color} className="contents">
          <span className="font-mono text-xs text-muted-foreground">
            {color}
          </span>
          <AudioPlayer
            variant="compact"
            color={color}
            src={voice.src}
            duration={voice.duration}
            aria-label={`Voice message, ${color}`}
            className={className}
          >
            <AudioPlayerPlayButton />
            <PlayerWaveform peaks={voice.peaks} />
            <AudioPlayerTime />
            <AudioPlayerSpeedButton />
          </AudioPlayer>
        </div>
      ))}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Waveform playback for voice notes and AI audio, from cards to chat bubbles. Space or K plays, M mutes, and the waveform is a slider (arrows seek 5s).",
  stories: [
    {
      name: "Usage",
      description:
        "A card with title, actions, waveform, time, speed, and mute. Drag or click the waveform to seek.",
      render: UsageStory,
    },
    {
      name: "Compact",
      description:
        "A pill for chat messages. The waveform grows with the clip's length.",
      render: CompactStory,
    },
    {
      name: "Multiple players",
      description:
        'Starting one player pauses any other where it stopped. Tertiary play buttons; the colored bubbles use color="current".',
      render: MultiplePlayersStory,
    },
    {
      name: "Short clip",
      description:
        "Under 10 seconds the speed button hides; the waveform is set to its minimum width.",
      render: ShortClipStory,
    },
    {
      name: "Error",
      description:
        "AudioPlayerError replaces the controls when the audio can't load. Retry loads it again.",
      render: ErrorStory,
    },
    {
      name: "Disabled",
      description: "Dims the player and ignores presses and seeks.",
      render: DisabledStory,
    },
    {
      name: "Colors",
      description:
        "accent (default), default, and current, which takes the text color.",
      render: ColorsStory,
    },
  ],
};
