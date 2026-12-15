"use client";

import { cva } from "class-variance-authority";
import { cn } from "cn";
import {
  CircleAlertIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "@/components/ui/button";
import { WaveformParentContext } from "@/components/ui/waveform";
import { DEFAULT_LOCALE, intlLocale, type Locale } from "@/i18n/config";

// HeroUI Pro Audio Player: plays one clip through a hidden <audio>.
// - Card: a `bg-surface shadow-surface` panel, 24px radius, 16px padding, 12px
//   gaps. A 36px meta row (14px/20px medium title, 12px/16px muted
//   description, muted 32px ghost actions) over the controls row: a 40px play
//   button, a 312px waveform that shrinks first, 13px/20px tabular time
//   ("0:42 / 2:18", the total muted), a 24px speed chip and a 32px mute
//   button. Below a 360px card the controls wrap and only the last action stays.
// - Compact: a pill (6px 12px 6px 6px padding, 10px gaps, 32px play button)
//   whose waveform grows 3px per second of audio, from 48px (8 bars) to 186px.
// - Color: `accent` (primary play button; the waveform turns primary only while
//   playing), `default` (neutral), or `current` (the text color, for colored
//   bubbles). A `tertiary` play button is a 10% tint of the text color (16% on
//   hover), its icon 14px in compact.
// - Motion (only once the status or speed changes after mount, `data-changed`):
//   the play/pause icons cross-fade from 0.9 scale in 150ms, the error row
//   cross-fades with the controls in 150ms, and a new speed rolls up 4px in
//   160ms, all on cubic-bezier(0.23, 1, 0.32, 1). See `audio-player` in
//   globals.css.
// Starting an exclusive player pauses any other (where it stopped).

type AudioPlayerStatus = "idle" | "playing" | "paused" | "ended" | "error";
type AudioPlayerVariant = "card" | "compact";
type AudioPlayerColor = "accent" | "default" | "current";

// Playback position from the media's `timeupdate` and seeks, outside React
// state: only the parts that show it subscribe. The waveform's playhead runs
// on its own between updates.
interface TimeStore {
  get: () => number;
  set: (time: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createTimeStore(): TimeStore {
  let time = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => time,
    set: (next) => {
      if (next === time) return;
      time = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

interface AudioPlayerContextValue {
  variant: AudioPlayerVariant;
  color: AudioPlayerColor;
  status: AudioPlayerStatus;
  playing: boolean;
  buffering: boolean;
  disabled: boolean;
  pending: boolean;
  muted: boolean;
  playbackRate: number;
  /** Length in seconds, once known (or from the `duration` prop). */
  duration: number | undefined;
  streaming: boolean;
  hasSource: boolean;
  time: TimeStore;
  /** Where focus should move once the error row or the controls render. */
  focusTarget: RefObject<"retry" | "play" | null>;
  toggle: () => void;
  seek: (time: number) => void;
  setPlaybackRate: (rate: number) => void;
  toggleMuted: () => void;
  retry: () => void;
}

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);

/** Status, position, and controls of the surrounding `AudioPlayer`. */
function useAudioPlayer() {
  const context = use(AudioPlayerContext);
  if (!context) {
    throw new Error("AudioPlayer parts must be used inside <AudioPlayer>.");
  }
  return context;
}

/** The playback position in seconds, re-rendering on every change. */
function useAudioPlayerTime() {
  const { time } = useAudioPlayer();
  return useSyncExternalStore(time.subscribe, time.get, () => 0);
}

// A `Waveform` placed inside takes the clip's length, position, speed, size,
// and color from here, and seeks the audio. Its own props override these.
function AudioPlayerWaveformBridge({ children }: { children: ReactNode }) {
  const {
    variant,
    color,
    playing,
    buffering,
    disabled,
    duration,
    playbackRate,
    seek,
  } = useAudioPlayer();
  const value = useAudioPlayerTime();
  return (
    <WaveformParentContext
      value={{
        variant: "static",
        size: variant === "compact" ? "sm" : "md",
        // An accent waveform stays neutral unless the clip is playing.
        color: color === "accent" && !playing ? "default" : color,
        duration: duration ?? 0,
        value,
        playing: playing && !buffering,
        playbackRate,
        disabled,
        onChange: seek,
        className:
          "w-(--audio-player-waveform-width) min-w-(--audio-player-waveform-min-width) flex-[0_1_auto]",
      }}
    >
      {children}
    </WaveformParentContext>
  );
}

type ClockDigits = { plain: Intl.NumberFormat; padded: Intl.NumberFormat };

const clockDigitsByLocale = new Map<Locale, ClockDigits>();

// The locale's digits (Bengali ০-৯ in `bn`), without grouping.
function clockDigits(locale: Locale): ClockDigits {
  let digits = clockDigitsByLocale.get(locale);
  if (!digits) {
    const tag = intlLocale(locale);
    digits = {
      plain: new Intl.NumberFormat(tag, { useGrouping: false }),
      padded: new Intl.NumberFormat(tag, {
        useGrouping: false,
        minimumIntegerDigits: 2,
      }),
    };
    clockDigitsByLocale.set(locale, digits);
  }
  return digits;
}

/** m:ss, or h:mm:ss for clips of an hour or more, in the locale's digits. */
function formatTime(seconds: number, withHours: boolean, locale: Locale) {
  const { plain, padded } = clockDigits(locale);
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = padded.format(total % 60);
  if (hours > 0 || withHours) {
    return `${plain.format(hours)}:${padded.format(minutes)}:${secs}`;
  }
  return `${plain.format(minutes)}:${secs}`;
}

// Audio elements of mounted exclusive players: starting one pauses the others.
const exclusiveAudio = new Set<HTMLAudioElement>();

const subscribeNothing = () => () => {};

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") ref(value);
  else if (ref) ref.current = value;
}

function isEditable(target: EventTarget) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement && target.type !== "range"))
  );
}

const audioPlayerVariants = cva(
  "group/audio-player audio-player relative flex min-w-0 gap-(--audio-player-gap) rounded-(--audio-player-radius) bg-surface p-(--audio-player-padding) text-foreground",
  {
    variants: {
      variant: {
        card: "@container/audio-player w-full flex-col [--audio-player-gap:12px] [--audio-player-padding:16px] [--audio-player-play-size:40px] [--audio-player-waveform-width:312px]",
        compact:
          "inline-flex max-w-full flex-row items-center rounded-full [--audio-player-gap:10px] [--audio-player-padding:6px_12px_6px_6px] [--audio-player-play-size:32px] [--audio-player-waveform-width:clamp(var(--audio-player-waveform-min-width),calc(var(--audio-player-waveform-min-width)+var(--audio-player-duration,infinity)*var(--audio-player-waveform-growth)),var(--audio-player-waveform-max-width))]",
      },
    },
  },
);

function AudioPlayer({
  src,
  duration: durationProp,
  variant = "card",
  color = "accent",
  preload = "metadata",
  exclusive = true,
  disabled = false,
  muted: mutedProp,
  defaultMuted = false,
  onMutedChange,
  playbackRate: playbackRateProp,
  defaultPlaybackRate = 1,
  onPlaybackRateChange,
  onPlayingChange,
  onEnded,
  onError,
  mediaMetadata,
  audioRef,
  className,
  style,
  children,
  onKeyDown,
  ...props
}: ComponentProps<"div"> & {
  /** The audio URL. Without it the play button is disabled. */
  src?: string;
  /** Known length in seconds; stands in until the media's length is known. */
  duration?: number;
  /** A standalone card, or a pill for chat messages. */
  variant?: AudioPlayerVariant;
  /** Ink for the play button and the waveform's progress. */
  color?: AudioPlayerColor;
  /** How much to load before playing. */
  preload?: "none" | "metadata" | "auto";
  /** Starting this player pauses any other exclusive player. */
  exclusive?: boolean;
  /** Dims the player and ignores presses and seeks. */
  disabled?: boolean;
  muted?: boolean;
  defaultMuted?: boolean;
  onMutedChange?: (muted: boolean) => void;
  playbackRate?: number;
  defaultPlaybackRate?: number;
  /** Called with the new speed, including changes the browser makes. */
  onPlaybackRateChange?: (rate: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onError?: (error: MediaError | null) => void;
  /** Title, artist, and artwork for the system's media controls. */
  mediaMetadata?: MediaMetadataInit;
  /** The hidden audio element. */
  audioRef?: Ref<HTMLAudioElement>;
}) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focusTarget = useRef<"retry" | "play" | null>(null);
  const [time] = useState(createTimeStore);
  const [status, setStatus] = useState<AudioPlayerStatus>("idle");
  const [buffering, setBuffering] = useState(false);
  const [mediaDuration, setMediaDuration] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [changed, setChanged] = useState(false);
  const [mutedState, setMutedState] = useState(defaultMuted);
  const [rateState, setRateState] = useState(defaultPlaybackRate);
  const [prevSrc, setPrevSrc] = useState(src);

  // Only a player mounted in the browser (not hydrated from the server) hides
  // its controls until the source loads, so a failing source never shows them.
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const [mountedInBrowser] = useState(hydrated);

  if (src !== prevSrc) {
    setPrevSrc(src);
    setStatus("idle");
    setBuffering(false);
    setMediaDuration(undefined);
    setLoaded(false);
  }

  const muted = mutedProp ?? mutedState;
  const playbackRate = playbackRateProp ?? rateState;
  const streaming = mediaDuration === Number.POSITIVE_INFINITY;
  const duration =
    mediaDuration !== undefined && Number.isFinite(mediaDuration)
      ? mediaDuration
      : streaming
        ? undefined
        : durationProp;
  const playing = status === "playing";
  const pending =
    Boolean(src) &&
    preload !== "none" &&
    status !== "error" &&
    !loaded &&
    (mountedInBrowser || reloading);

  useEffect(() => {
    const element = audio.current;
    if (element) element.muted = muted;
  }, [muted]);

  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    element.defaultPlaybackRate = playbackRate;
    element.playbackRate = playbackRate;
  }, [playbackRate]);

  useEffect(() => {
    time.set(audio.current?.currentTime ?? 0);
  }, [time, src]);

  useEffect(() => {
    const element = audio.current;
    if (!element || !exclusive) return;
    exclusiveAudio.add(element);
    return () => {
      exclusiveAudio.delete(element);
    };
  }, [exclusive]);

  const seek = (next: number) => {
    const element = audio.current;
    if (!element || disabled) return;
    const end = duration ?? Number.POSITIVE_INFINITY;
    const target = Math.min(Math.max(next, 0), end);
    element.currentTime = target;
    time.set(target);
    if (status === "idle" || status === "ended") setStatus("paused");
  };

  const showInMediaSession = (element: HTMLAudioElement) => {
    if (!mediaMetadata || !("mediaSession" in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata(mediaMetadata);
    navigator.mediaSession.setActionHandler("play", () => {
      void element.play().catch(() => {});
    });
    navigator.mediaSession.setActionHandler("pause", () => element.pause());
    navigator.mediaSession.setActionHandler("seekto", (details) => {
      if (details.seekTime !== undefined) seek(details.seekTime);
    });
  };

  const handleMediaEvent = useEffectEvent((event: Event) => {
    const element = audio.current;
    if (!element) return;
    switch (event.type) {
      case "loadedmetadata":
      case "durationchange":
        if (!Number.isNaN(element.duration)) {
          setMediaDuration(element.duration);
        }
        if (event.type === "loadedmetadata") {
          setLoaded(true);
          setReloading(false);
        }
        break;
      case "play":
        for (const other of exclusiveAudio) {
          if (other !== element && !other.paused) other.pause();
        }
        setStatus("playing");
        setChanged(true);
        onPlayingChange?.(true);
        showInMediaSession(element);
        break;
      case "waiting":
        setBuffering(true);
        break;
      case "playing":
      case "canplay":
        setBuffering(false);
        break;
      case "pause":
        setBuffering(false);
        setStatus(element.ended ? "ended" : "paused");
        setChanged(true);
        onPlayingChange?.(false);
        break;
      case "ended":
        setStatus("ended");
        time.set(element.duration);
        onEnded?.();
        break;
      case "timeupdate":
      case "seeked":
        time.set(element.currentTime);
        break;
      case "ratechange":
        if (element.playbackRate !== playbackRate) {
          if (playbackRateProp === undefined) {
            setRateState(element.playbackRate);
          }
          onPlaybackRateChange?.(element.playbackRate);
        }
        break;
      case "volumechange":
        if (element.muted !== muted) {
          if (mutedProp === undefined) setMutedState(element.muted);
          onMutedChange?.(element.muted);
        }
        break;
      case "error":
        // A control (or Retry, mid-reload) had focus: hand it to Retry.
        if (
          root.current?.contains(document.activeElement) ||
          focusTarget.current === "play"
        ) {
          focusTarget.current = "retry";
        }
        setStatus("error");
        setBuffering(false);
        setReloading(false);
        setChanged(true);
        onError?.(element.error);
        break;
    }
  });

  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    const types = [
      "loadedmetadata",
      "durationchange",
      "play",
      "waiting",
      "playing",
      "canplay",
      "pause",
      "ended",
      "timeupdate",
      "seeked",
      "ratechange",
      "volumechange",
      "error",
    ];
    const listener = (event: Event) => handleMediaEvent(event);
    for (const type of types) element.addEventListener(type, listener);
    // The metadata may have loaded before the listeners were attached.
    if (element.readyState >= HTMLMediaElement.HAVE_METADATA) {
      setLoaded(true);
      setMediaDuration(element.duration);
    }
    if (element.error) setStatus("error");
    return () => {
      for (const type of types) element.removeEventListener(type, listener);
      element.pause();
    };
  }, []);

  const retry = () => {
    const element = audio.current;
    if (!element) return;
    if (root.current?.contains(document.activeElement)) {
      focusTarget.current = "play";
    }
    setStatus("idle");
    setBuffering(false);
    setLoaded(false);
    setReloading(preload !== "none");
    element.load();
  };

  const toggle = () => {
    const element = audio.current;
    if (!element || disabled || !src) return;
    if (status === "error") {
      retry();
      return;
    }
    if (element.paused) {
      // Failures arrive as the element's `error` event.
      void element.play().catch(() => {});
    } else {
      element.pause();
    }
  };

  const setPlaybackRate = (rate: number) => {
    if (playbackRateProp === undefined) setRateState(rate);
    setChanged(true);
    onPlaybackRateChange?.(rate);
  };

  const toggleMuted = () => {
    if (mutedProp === undefined) setMutedState(!muted);
    onMutedChange?.(!muted);
  };

  // Space or K plays and pauses, M mutes (Space stays with focused buttons).
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (
      event.defaultPrevented ||
      disabled ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      isEditable(event.target)
    ) {
      return;
    }
    const key = event.key.toLowerCase();
    const onButton =
      event.target instanceof Element && event.target.closest("button");
    if (key === "k" || (key === " " && !onButton)) {
      event.preventDefault();
      toggle();
    } else if (key === "m") {
      event.preventDefault();
      toggleMuted();
    }
  };

  return (
    <div
      ref={root}
      role="group"
      data-slot="audio-player"
      data-variant={variant}
      data-color={color}
      data-status={status}
      data-playing={playing || undefined}
      data-buffering={buffering || undefined}
      data-muted={muted || undefined}
      data-disabled={disabled || undefined}
      data-streaming={streaming || undefined}
      data-changed={changed || undefined}
      data-pending={pending || undefined}
      className={cn(audioPlayerVariants({ variant }), className)}
      style={
        duration === undefined
          ? style
          : ({ "--audio-player-duration": duration, ...style } as CSSProperties)
      }
      onKeyDown={handleKeyDown}
      {...props}
    >
      <AudioPlayerContext
        value={{
          variant,
          color,
          status,
          playing,
          buffering,
          disabled,
          pending,
          muted,
          playbackRate,
          duration,
          streaming,
          hasSource: Boolean(src),
          time,
          focusTarget,
          toggle,
          seek,
          setPlaybackRate,
          toggleMuted,
          retry,
        }}
      >
        <AudioPlayerWaveformBridge>{children}</AudioPlayerWaveformBridge>
      </AudioPlayerContext>
      {/* biome-ignore lint/a11y/useMediaCaption: voice clips; the player's own controls stand in for the native ones. */}
      <audio
        ref={(element) => {
          audio.current = element;
          assignRef(audioRef, element);
        }}
        data-slot="audio-player-audio"
        preload={preload}
        src={src || undefined}
      />
    </div>
  );
}

/** The first row of a card: title, description, and actions. */
function AudioPlayerMeta({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="audio-player-meta"
      className={cn(
        "grid min-h-9 grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-4",
        className,
      )}
      {...props}
    />
  );
}

function AudioPlayerTitle({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="audio-player-title"
      className={cn(
        "col-start-1 truncate text-sm leading-5 font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function AudioPlayerDescription({
  className,
  ...props
}: ComponentProps<"div">) {
  return (
    <div
      data-slot="audio-player-description"
      className={cn(
        "col-start-1 truncate text-xs leading-4 text-muted-foreground tabular-nums",
        className,
      )}
      {...props}
    />
  );
}

/** Buttons at the end of the first row. Below 360px only the last one shows. */
function AudioPlayerActions({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="audio-player-actions"
      className={cn(
        "col-start-2 row-span-2 row-start-1 flex items-center gap-1 [&_[data-slot=button]]:text-muted-foreground @max-[360px]/audio-player:[&>:not(:last-child)]:hidden",
        className,
      )}
      {...props}
    />
  );
}

/** The second row of a card: play, waveform, time, speed, and volume. */
function AudioPlayerControls({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="audio-player-controls"
      className={cn(
        "flex min-w-0 items-center gap-(--audio-player-gap)",
        // Narrow card: the waveform fills the first row, the rest wraps under it.
        "@max-[360px]/audio-player:flex-wrap @max-[360px]/audio-player:gap-x-1 @max-[360px]/audio-player:*:data-[slot=audio-player-play-button]:me-[calc(var(--audio-player-gap)-4px)] @max-[360px]/audio-player:*:data-[slot=waveform]:flex-[1_1_calc(100%-var(--audio-player-play-size)-var(--audio-player-gap))]",
        className,
      )}
      {...props}
    />
  );
}

const playButtonVariants = cva(
  "grid size-(--audio-player-play-size) min-w-(--audio-player-play-size) shrink-0 place-items-center p-0 data-[buffering]:opacity-(--audio-player-buffering-opacity) md:size-(--audio-player-play-size)",
  {
    variants: {
      variant: {
        primary: "",
        tertiary:
          "bg-current/10 text-current hover:bg-current/16 active:bg-current/16 aria-expanded:bg-current/16",
        ghost: "text-current",
      },
      color: {
        accent: "",
        default: "",
        current: "",
      },
    },
    compoundVariants: [
      {
        variant: "primary",
        color: "default",
        className:
          "bg-default text-foreground hover:bg-default-hover active:bg-default-hover",
      },
      {
        variant: "primary",
        color: "current",
        className:
          "bg-current text-current hover:bg-[color-mix(in_oklab,currentColor_88%,var(--background))] active:bg-[color-mix(in_oklab,currentColor_88%,var(--background))] [&>svg]:audio-player-contrast",
      },
    ],
  },
);

/** Plays and pauses, and loads the clip again after an error. */
function AudioPlayerPlayButton({
  variant = "primary",
  className,
  children,
  ref,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  /** `tertiary` and `ghost` are quiet buttons in the player's text color. */
  variant?: "primary" | "tertiary" | "ghost";
}) {
  const {
    variant: playerVariant,
    color,
    status,
    playing,
    buffering,
    disabled,
    pending,
    hasSource,
    focusTarget,
    toggle,
  } = useAudioPlayer();
  const t = useTranslations("ui.audioPlayer");
  const button = useRef<HTMLButtonElement>(null);

  // Back from an error (Retry had focus): focus returns here once visible.
  useEffect(() => {
    if (focusTarget.current === "play" && status !== "error" && !pending) {
      focusTarget.current = null;
      button.current?.focus();
    }
  }, [focusTarget, status, pending]);

  const quietIcon = playerVariant === "compact" && variant !== "primary";
  const iconClass = cn(
    "audio-player-icon",
    quietIcon ? "size-3.5" : "size-(--audio-player-icon-size)",
  );

  return (
    <Button
      ref={(element) => {
        button.current = element;
        assignRef(ref, element);
      }}
      data-slot="audio-player-play-button"
      data-status={status}
      data-buffering={buffering || undefined}
      variant={
        variant === "primary"
          ? "default"
          : variant === "tertiary"
            ? "tertiary"
            : "ghost"
      }
      size="icon"
      aria-label={
        status === "error" ? t("retry") : playing ? t("pause") : t("play")
      }
      disabled={disabled || !hasSource}
      onClick={toggle}
      className={cn(playButtonVariants({ variant, color }), className)}
      {...props}
    >
      {children ?? (
        <>
          <PlayIcon
            aria-hidden="true"
            data-slot="audio-player-play-icon"
            data-hidden={playing || undefined}
            fill="currentColor"
            className={iconClass}
          />
          <PauseIcon
            aria-hidden="true"
            data-slot="audio-player-pause-icon"
            data-hidden={!playing || undefined}
            fill="currentColor"
            className={iconClass}
          />
        </>
      )}
    </Button>
  );
}

/** The time in a <time> element; never announced while the clip plays. */
function AudioPlayerTime({
  type,
  className,
  children,
  ...props
}: ComponentProps<"time"> & {
  /**
   * `progress` (card default) shows "0:42 / 2:18", `elapsed` (compact default)
   * the position (the length until the clip starts), `remaining` the time left.
   */
  type?: "progress" | "elapsed" | "remaining";
}) {
  const { variant, status, duration, time } = useAudioPlayer();
  const locale = useLocale();
  // Whole seconds only, so this re-renders once a second while playing.
  const seconds = useSyncExternalStore(
    time.subscribe,
    () => Math.floor(time.get()),
    () => 0,
  );
  const resolvedType = type ?? (variant === "compact" ? "elapsed" : "progress");
  const withHours = (duration ?? 0) >= 3600;
  const shown =
    resolvedType === "elapsed" && status === "idle" && duration !== undefined
      ? duration
      : resolvedType === "remaining"
        ? Math.max(0, (duration ?? 0) - seconds)
        : seconds;

  return (
    <time
      data-slot="audio-player-time"
      data-type={resolvedType}
      data-pending={duration === undefined || undefined}
      dateTime={`PT${Math.floor(shown)}S`}
      className={cn(
        "flex-1 text-[13px] leading-5 whitespace-pre tabular-nums group-data-[buffering]/audio-player:text-muted-foreground group-data-[variant=compact]/audio-player:flex-none group-data-[buffering]/audio-player:group-data-[color=current]/audio-player:text-current/65",
        className,
      )}
      {...props}
    >
      {children ??
        (resolvedType === "progress" ? (
          <>
            <span data-slot="audio-player-time-current">
              {formatTime(seconds, withHours, locale)}
            </span>
            {duration !== undefined && (
              <span
                data-slot="audio-player-time-total"
                className="text-muted-foreground group-data-[color=current]/audio-player:text-current/65"
              >
                {` / ${formatTime(duration, withHours, locale)}`}
              </span>
            )}
          </>
        ) : (
          `${resolvedType === "remaining" ? "-" : ""}${formatTime(shown, withHours, locale)}`
        ))}
    </time>
  );
}

const DEFAULT_RATES = [1, 1.25, 1.5, 2];

/** Steps through playback speeds. Hidden for clips under 10 seconds. */
function AudioPlayerSpeedButton({
  rates = DEFAULT_RATES,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size"> & {
  /** Speeds each press steps through, wrapping at the end. */
  rates?: number[];
}) {
  const { playbackRate, setPlaybackRate, duration, disabled } =
    useAudioPlayer();
  const t = useTranslations("ui.audioPlayer");
  if (duration !== undefined && duration < 10) return null;

  const next = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
  return (
    <Button
      data-slot="audio-player-speed-button"
      variant="tertiary"
      size="xs"
      disabled={disabled}
      onClick={() => setPlaybackRate(next ?? rates[0] ?? 1)}
      className={cn(
        "h-(--audio-player-chip-height) min-w-0 shrink-0 gap-0 rounded-2xl px-2 text-xs leading-4 font-medium text-foreground tabular-nums md:h-(--audio-player-chip-height)",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <span className="sr-only">{`${t("speed")} `}</span>
          {/* Keyed so a new rate mounts and rolls in (see globals.css). */}
          <span
            key={playbackRate}
            data-slot="audio-player-speed-value"
            className="inline-block"
          >
            {t("rate", { rate: playbackRate })}
          </span>
        </>
      )}
    </Button>
  );
}

/** Mutes and unmutes the audio. */
function AudioPlayerVolumeButton({
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size">) {
  const { muted, toggleMuted, disabled } = useAudioPlayer();
  const t = useTranslations("ui.audioPlayer");
  const Icon = muted ? VolumeXIcon : Volume2Icon;
  return (
    <Button
      data-slot="audio-player-volume-button"
      data-muted={muted || undefined}
      variant="ghost"
      size="icon-sm"
      aria-label={muted ? t("unmute") : t("mute")}
      disabled={disabled}
      onClick={toggleMuted}
      className={cn(
        "size-(--audio-player-volume-size) min-w-(--audio-player-volume-size) shrink-0 text-muted-foreground md:size-(--audio-player-volume-size)",
        className,
      )}
      {...props}
    >
      {children ?? (
        <Icon
          aria-hidden="true"
          data-slot="audio-player-volume-icon"
          className="size-(--audio-player-icon-size)"
        />
      )}
    </Button>
  );
}

/** Replaces the controls row while the audio can't load, with a Retry button. */
function AudioPlayerError({
  title,
  description,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  title?: ReactNode;
  description?: ReactNode;
}) {
  const { status } = useAudioPlayer();
  const t = useTranslations("ui.audioPlayer");
  if (status !== "error") return null;
  return (
    <div
      role="alert"
      data-slot="audio-player-error"
      className={cn(
        "flex min-h-(--audio-player-play-size) min-w-0 items-center gap-(--audio-player-gap)",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <span
            data-slot="audio-player-error-icon"
            className="flex size-10 shrink-0 items-center justify-center text-danger"
          >
            <CircleAlertIcon aria-hidden="true" className="size-5" />
          </span>
          <div
            data-slot="audio-player-error-content"
            className="flex min-w-0 flex-1 flex-col"
          >
            <div
              data-slot="audio-player-error-title"
              className="truncate text-sm leading-5 font-medium text-foreground"
            >
              {title === undefined ? t("errorTitle") : title}
            </div>
            <div
              data-slot="audio-player-error-description"
              className="truncate text-xs leading-4 text-muted-foreground"
            >
              {description === undefined ? t("errorDescription") : description}
            </div>
          </div>
          <AudioPlayerRetryButton />
        </>
      )}
    </div>
  );
}

function AudioPlayerRetryButton() {
  const { retry, focusTarget } = useAudioPlayer();
  const t = useTranslations("ui.audioPlayer");
  const button = useRef<HTMLButtonElement>(null);

  // The error hid a focused control: focus moves here.
  useEffect(() => {
    if (focusTarget.current === "retry") {
      focusTarget.current = null;
      button.current?.focus();
    }
  }, [focusTarget]);

  return (
    <Button
      ref={button}
      data-slot="audio-player-retry-button"
      variant="tertiary"
      size="sm"
      onClick={retry}
      className="h-8 shrink-0 gap-1.5 ps-2.5 pe-3 text-[13px] leading-5 font-medium text-foreground md:h-8"
    >
      <RotateCcwIcon aria-hidden="true" className="size-4" />
      {t("retry")}
    </Button>
  );
}

export {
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
  formatTime,
  useAudioPlayer,
  useAudioPlayerTime,
};
