"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cn } from "cn";
import {
  CheckIcon,
  CircleAlertIcon,
  MicIcon,
  MicOffIcon,
  XIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import {
  WaveformParentContext,
  type WaveformProps,
} from "@/components/ui/waveform";
import { useAudioLevels } from "@/hooks/use-audio-levels";
import { intlLocale, type Locale } from "@/i18n/config";

// HeroUI Pro SpeechInput: voice dictation, as a floating capsule or inside
// PromptInput. It records the microphone with MediaRecorder and hands the
// clip to `onTranscribe` with an AbortSignal (Cancel, Escape and unmount
// abort it).
//
// Capsule: a 48px pill (24px radius, `surface` + `shadow-surface`). The
// recording bar is 22.5rem wide with 16px/6px insets, 12px gaps (8px between
// the dot, label and timer, 4px between Cancel and Confirm), 36px buttons, a
// 6px danger dot pulsing to 40% over 1.4s, a 12px/16px medium muted label,
// a 13px/18px medium timer and status, and a flexible `sm` Waveform (48px
// minimum). Notices (denied, no-speech, unavailable) fit their words with
// 8px insets around a 32px secondary Retry button.
//
// Toggle motion: the shell grows about its centre from the trigger to the bar
// on Apple's Spring(0.36, bounce 0.3) over 530ms and folds back on
// Spring(0.29, bounce 0.1) over 270ms; the bar's parts ride its edges from a
// 0.95 scale, the waveform fades in after 100ms, and the mic icon fades out
// and back. Hold mode keeps the trigger and pops the bar in from 0.95 on a
// 350ms spring. Composer (in PromptInput) cross-fades the bar (rising 4px,
// 200ms out-quint) with the field, in the same grid cell. Status changes fade
// the parts in over 120ms; Confirm swaps Stop for a check (scale 0.5) while
// silence counts down. The CSS lives in the `speech-input.tsx` block of
// `globals.css`.
//
// Streaming (`onStream`): live dictation instead of a clip. Once the
// microphone opens, `onStream` gets the stream and an AbortSignal and
// returns a handle whose `finish()` flushes the last words (Stop, the
// shortcut, `maxDuration`); `replaceStream` swaps in another microphone
// mid-session; the status is `transcribing` ("Finishing…")
// until it settles, then `ready`. Your text field stays in use: wrap it in
// `SpeechInputField` (it is never hidden here) and put what the bar replaces
// in `SpeechInputIdle`, in the same grid cell as the bar (a composer's
// toolbar row). The trigger and Confirm share one slot (Confirm spins while
// finishing), so nothing beside them moves. Focus stays in the text field
// when it was there; after Stop it returns to the field without moving the
// caret, so put the caret where the words ended.

type SpeechInputState =
  | "idle"
  | "requesting"
  | "recording"
  | "transcribing"
  | "ready"
  | "denied"
  | "no-speech"
  | "unavailable";

type SpeechInputNotice = "denied" | "no-speech" | "unavailable";
type SpeechInputVariant = "capsule" | "composer";
type SpeechInputColor = "accent" | "default" | "current";
type SpeechInputMode = "toggle" | "hold";

interface SpeechInputRecording {
  /** The clip in the browser's default MediaRecorder format. */
  audio: Blob;
  /** Length in seconds. */
  duration: number;
  /** Aborted by Cancel, Escape, or unmount. */
  signal: AbortSignal;
}

/** What `onStream` gets once the microphone is open. */
interface SpeechInputStreamSession {
  /** The open microphone; its tracks stop when the session ends. */
  stream: MediaStream;
  /** Aborted by Cancel, Escape, unmount, `noSpeech` and `fail`. */
  signal: AbortSignal;
  /** Ends it as Stop does: the handle's `finish` runs, then `ready`. */
  finish: () => void;
  /** Ends it with nothing to keep: the `no-speech` notice. */
  noSpeech: () => void;
  /** Ends it on an error: back to `idle`, then `onError(error)`. */
  fail: (error: unknown) => void;
  /**
   * Puts another open microphone in its place (a device switch) while
   * recording: the old one's tracks stop, the waveform follows the new one,
   * and its tracks stop when the session ends. False (and the new tracks
   * stopped) once the session is over or finishing.
   */
  replaceStream: (stream: MediaStream) => boolean;
}

interface SpeechInputStreamHandle {
  /** Flush the last words; the status is `transcribing` until it settles. */
  finish: () => unknown;
}

interface SpeechInputStatusLabelProps {
  status: SpeechInputState;
  /** Seconds left before silence stops the recording, or null. */
  countdown: number | null;
  defaultLabel: string;
}

interface SpeechInputRenderProps {
  status: SpeechInputState;
  isActive: boolean;
  isExiting: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
}

type StatusLabel = (props: SpeechInputStatusLabelProps) => ReactNode;

interface SpeechInputContextValue {
  status: SpeechInputState;
  /** What the bar shows; it keeps an active status while it leaves. */
  barStatus: SpeechInputState;
  variant: SpeechInputVariant;
  color: SpeechInputColor;
  mode: SpeechInputMode;
  /** Live dictation (`onStream`) rather than a recorded clip. */
  streaming: boolean;
  disabled: boolean;
  isEntering: boolean;
  isExiting: boolean;
  countdown: number | null;
  startedAt: number | null;
  maxDuration: number | undefined;
  stream: MediaStream | null;
  statusLabel: StatusLabel | undefined;
  start: () => void;
  confirm: () => void;
  cancel: () => void;
  retry: () => void;
  holdStart: () => void;
  holdEnd: (commit: boolean) => void;
  setCancelling: (cancelling: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  confirmRef: RefObject<HTMLButtonElement | null>;
  retryRef: RefObject<HTMLButtonElement | null>;
  fieldRef: RefObject<HTMLElement | null>;
  barRef: RefObject<HTMLDivElement | null>;
}

const SpeechInputContext = createContext<SpeechInputContextValue | null>(null);
// Parts inside the bar show the bar's (possibly leaving) status.
const SpeechInputBarContext = createContext(false);

function useSpeechInput() {
  const context = use(SpeechInputContext);
  if (!context) {
    throw new Error("SpeechInput parts must be used inside <SpeechInput>.");
  }
  return context;
}

function usePartStatus() {
  const context = useSpeechInput();
  return use(SpeechInputBarContext) ? context.barStatus : context.status;
}

function isNotice(status: SpeechInputState): status is SpeechInputNotice {
  return (
    status === "denied" || status === "no-speech" || status === "unavailable"
  );
}

/** The bar shows while recording, transcribing, or showing a notice. */
function isActiveStatus(status: SpeechInputState) {
  return (
    status === "recording" || status === "transcribing" || isNotice(status)
  );
}

type SpeechInputTranslator = ReturnType<
  typeof useTranslations<"ui.speechInput">
>;

type NoticeKey = "denied" | "noSpeech" | "unavailable";

// The visible status text (`ui.speechInput.*`); empty for the other states.
const STATUS_TEXT: Record<
  SpeechInputState,
  "transcribingStatus" | NoticeKey | null
> = {
  idle: null,
  requesting: null,
  recording: null,
  transcribing: "transcribingStatus",
  ready: null,
  denied: "denied",
  "no-speech": "noSpeech",
  unavailable: "unavailable",
};

// Streaming finishes in a moment: only its start and end are announced.
const STREAM_ANNOUNCEMENT: Partial<
  Record<SpeechInputState, "dictating" | "dictationFinished" | null>
> = {
  recording: "dictating",
  transcribing: null,
  ready: "dictationFinished",
};

// What the status region announces when the state changes.
const ANNOUNCEMENT: Record<
  SpeechInputState,
  "recording" | "transcribing" | "ready" | NoticeKey | null
> = {
  idle: null,
  requesting: null,
  recording: "recording",
  transcribing: "transcribing",
  ready: "ready",
  denied: "denied",
  "no-speech": "noSpeech",
  unavailable: "unavailable",
};

function statusText(t: SpeechInputTranslator, status: SpeechInputState) {
  const key = STATUS_TEXT[status];
  return key ? t(key) : "";
}

function announcementText(
  t: SpeechInputTranslator,
  status: SpeechInputState,
  streaming: boolean,
) {
  const key =
    streaming && Object.hasOwn(STREAM_ANNOUNCEMENT, status)
      ? STREAM_ANNOUNCEMENT[status]
      : ANNOUNCEMENT[status];
  return key ? t(key) : "";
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

/** Seconds as `0:42`, or `1:02:03` from an hour, in the locale's digits. */
function formatTime(seconds: number, locale: Locale) {
  const { plain, padded } = clockDigits(locale);
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = padded.format(whole % 60);
  return hours > 0
    ? `${plain.format(hours)}:${padded.format(minutes)}:${rest}`
    : `${plain.format(minutes)}:${rest}`;
}

function openMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) {
    return Promise.reject(
      new DOMException("No microphone is available.", "NotFoundError"),
    );
  }
  return navigator.mediaDevices.getUserMedia({ audio: true });
}

// Permission errors are `denied`; a missing or busy microphone `unavailable`.
function noticeFor(error: unknown): SpeechInputNotice {
  const name = error instanceof Error ? error.name : "";
  return name === "NotAllowedError" ||
    name === "SecurityError" ||
    name === "PermissionDeniedError"
    ? "denied"
    : "unavailable";
}

function stopTracks(stream: MediaStream | undefined) {
  for (const track of stream?.getTracks() ?? []) {
    track.stop();
  }
}

function stopRecorder(recorder: MediaRecorder) {
  return new Promise<void>((resolve) => {
    if (recorder.state === "inactive") {
      resolve();
      return;
    }
    recorder.addEventListener("stop", () => resolve(), { once: true });
    recorder.stop();
  });
}

// Calls `done` once the root's enter or exit transitions finish (the bar, the
// shell, the field, the trigger icon; not the waveform's own), or after a
// second at most.
function afterTransitions(root: HTMLElement, done: () => void) {
  let cancelled = false;
  const finish = () => {
    if (!cancelled) {
      cancelled = true;
      done();
    }
  };
  const timeout = window.setTimeout(finish, 1000);
  const frame = requestAnimationFrame(() => {
    const transitions = root
      .getAnimations({ subtree: true })
      .filter((animation) => {
        if (!(animation instanceof CSSTransition)) return false;
        const target =
          animation.effect instanceof KeyframeEffect
            ? animation.effect.target
            : null;
        return !target?.closest('[data-slot="waveform"]');
      });
    void Promise.allSettled(
      transitions.map((animation) => animation.finished),
    ).then(finish);
  });
  return () => {
    cancelled = true;
    window.clearTimeout(timeout);
    cancelAnimationFrame(frame);
  };
}

const FIELD_CONTROL =
  'textarea, input, [contenteditable=""], [contenteditable="true"]';

function focusFieldEnd(field: HTMLElement | null, keepCaret = false) {
  const control = field?.querySelector<HTMLElement>(FIELD_CONTROL);
  if (!control) return false;
  control.focus();
  if (keepCaret) return true;
  if (
    control instanceof HTMLTextAreaElement ||
    control instanceof HTMLInputElement
  ) {
    const end = control.value.length;
    control.setSelectionRange(end, end);
  } else {
    const selection = window.getSelection();
    selection?.selectAllChildren(control);
    selection?.collapseToEnd();
  }
  return true;
}

interface Session {
  controller: AbortController;
  chunks: Blob[];
  stream?: MediaStream;
  recorder?: MediaRecorder;
  /** Streaming: what `onStream` returned. */
  handle?: Promise<SpeechInputStreamHandle>;
  finishing?: boolean;
  startedAt: number;
}

type FocusTarget = "confirm" | "field" | "trigger" | "retry" | null;

const SPEECH_MIN_LEVEL = 0.12;
const SPEECH_ABOVE_FLOOR = 0.12;
const COUNTDOWN_MS = 3000;

function SpeechInput({
  onTranscribe,
  onStream,
  onCancel,
  variant = "capsule",
  color = "accent",
  mode = "toggle",
  silenceTimeout,
  maxDuration,
  getStream,
  status: statusProp,
  disabled = false,
  onStatusChange,
  onError,
  statusLabel,
  className,
  children,
  onKeyDown,
  ...props
}: Omit<ComponentProps<"div">, "children" | "color"> & {
  /**
   * Called with the recording on confirm. The status is `transcribing` until
   * a returned promise settles, then `ready`; a rejection returns to `idle`
   * and calls `onError`. Put the text where it belongs, such as the prompt.
   */
  onTranscribe?: (recording: SpeechInputRecording) => unknown;
  /**
   * Live dictation: called once the microphone is open, instead of
   * recording a clip. Return (or resolve to) a handle whose `finish()`
   * flushes the last words; a rejection returns to `idle` and calls
   * `onError`. Words go into your field as they come.
   */
  onStream?: (
    session: SpeechInputStreamSession,
  ) => SpeechInputStreamHandle | Promise<SpeechInputStreamHandle>;
  /** Called when Cancel, Escape, or a hold released off the trigger drops it. */
  onCancel?: () => void;
  /** A floating pill, or a row in place of a prompt's text field. */
  variant?: SpeechInputVariant;
  /** Ink for Confirm and the transcribing crest. */
  color?: SpeechInputColor;
  /** Start and stop with separate presses, or record while pressed. */
  mode?: SpeechInputMode;
  /**
   * Milliseconds of silence before the recording stops on its own, counting
   * down its last three seconds. With no speech at all it turns `no-speech`.
   */
  silenceTimeout?: number;
  /** Longest recording in seconds; it stops and transcribes when reached. */
  maxDuration?: number;
  /**
   * Opens the microphone (default `getUserMedia({ audio: true })`). Return
   * your own stream to pick a device. Its tracks stop when recording ends.
   */
  getStream?: () => Promise<MediaStream>;
  /** Overrides the status the recording derives, such as for a preview. */
  status?: SpeechInputState;
  /** Dims the trigger, shows a crossed-out microphone, and ignores presses. */
  disabled?: boolean;
  onStatusChange?: (status: SpeechInputState) => void;
  /** Called when the microphone, the recorder, or `onTranscribe` fails. */
  onError?: (error: unknown) => void;
  /** Replaces the words announced when the status changes. */
  statusLabel?: StatusLabel;
  /** The parts, or a function of the status. */
  children?: ReactNode | ((values: SpeechInputRenderProps) => ReactNode);
}) {
  const t = useTranslations("ui.speechInput");
  const streaming = onStream !== undefined;
  const [ownStatus, setOwnStatus] = useState<SpeechInputState>("idle");
  const status = statusProp ?? ownStatus;
  const active = isActiveStatus(status);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);

  // The bar keeps showing an active status while it leaves (`exiting`), and
  // `entering` holds while it comes in, so the parts only fade on later
  // changes. `changed` gates all motion, so a mount shows its status as is.
  const [lastStatus, setLastStatus] = useState(status);
  const [barStatus, setBarStatus] = useState(status);
  const [entering, setEntering] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [changed, setChanged] = useState(false);
  if (status !== lastStatus) {
    const barShowing = isActiveStatus(barStatus);
    setLastStatus(status);
    setChanged(true);
    if (active) {
      setBarStatus(status);
      setExiting(false);
      if (!barShowing) setEntering(true);
    } else if (barShowing) {
      setExiting(true);
      setEntering(false);
    } else {
      setBarStatus(status);
    }
  }

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const holding = useRef(false);
  const focusTarget = useRef<FocusTarget>(null);
  const silence = useRef({ last: 0, heard: false, floor: -1, fired: false });
  const countdownRef = useRef<number | null>(null);

  const setStatus = (next: SpeechInputState) => {
    setOwnStatus(next);
    if (next !== "recording") {
      countdownRef.current = null;
      setCountdown(null);
    }
  };

  const release = (current: Session) => {
    if (current.recorder && current.recorder.state !== "inactive") {
      current.recorder.stop();
    }
    stopTracks(current.stream);
    setStream(null);
  };

  const start = async () => {
    if (disabled || session.current) return;
    const current: Session = {
      controller: new AbortController(),
      chunks: [],
      startedAt: 0,
    };
    session.current = current;
    setStatus("requesting");

    let opened: MediaStream;
    try {
      if (!streaming && typeof MediaRecorder === "undefined") {
        throw new DOMException(
          "MediaRecorder is unavailable.",
          "NotFoundError",
        );
      }
      opened = await (getStream ?? openMicrophone)();
    } catch (error) {
      if (session.current !== current) return;
      session.current = null;
      focusTarget.current = "retry";
      setStatus(noticeFor(error));
      onError?.(error);
      return;
    }
    // Cancelled (or a hold released) while the microphone was opening.
    if (session.current !== current) {
      stopTracks(opened);
      return;
    }

    if (onStream) {
      begin(current, opened);
      const live: SpeechInputStreamSession = {
        stream: opened,
        signal: current.controller.signal,
        finish: () => {
          if (session.current === current) void confirm();
        },
        noSpeech: () => {
          if (session.current === current) endWithoutSpeech();
        },
        fail: (error) => fail(current, error),
        replaceStream: (next) => {
          if (session.current !== current || current.finishing) {
            stopTracks(next);
            return false;
          }
          const previous = current.stream;
          current.stream = next;
          setStream(next);
          stopTracks(previous);
          return true;
        },
      };
      const handle = Promise.resolve().then(() => onStream(live));
      current.handle = handle;
      handle.catch((error: unknown) => fail(current, error));
      return;
    }

    try {
      const recorder = new MediaRecorder(opened);
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) current.chunks.push(event.data);
      });
      recorder.start();
      current.recorder = recorder;
    } catch (error) {
      stopTracks(opened);
      session.current = null;
      focusTarget.current = "retry";
      setStatus("unavailable");
      onError?.(error);
      return;
    }

    begin(current, opened);
  };

  function begin(current: Session, opened: MediaStream) {
    current.stream = opened;
    current.startedAt = performance.now();
    silence.current = {
      last: current.startedAt,
      heard: false,
      floor: -1,
      fired: false,
    };
    if (mode === "toggle") focusTarget.current = "confirm";
    setStream(opened);
    setStartedAt(Date.now());
    setStatus("recording");
  }

  // A streaming session that broke (or whose `onStream` rejected).
  function fail(current: Session, error: unknown) {
    if (session.current !== current) return;
    session.current = null;
    current.controller.abort();
    release(current);
    setCancelling(false);
    focusTarget.current = "trigger";
    setStatus("idle");
    onError?.(error);
  }

  // Streaming: the microphone stops at once; the last words still arrive.
  const finishStream = async (
    current: Session,
    handle: Promise<SpeechInputStreamHandle>,
  ) => {
    stopTracks(current.stream);
    setStream(null);
    setCancelling(false);
    setStatus("transcribing");
    const { signal } = current.controller;
    try {
      await (await handle).finish();
    } catch (error) {
      fail(current, error);
      return;
    }
    if (signal.aborted || session.current !== current) return;
    session.current = null;
    focusTarget.current = "field";
    setStatus("ready");
  };

  const confirm = async () => {
    const current = session.current;
    if (!current) return;
    if (current.handle) {
      if (!current.finishing) {
        current.finishing = true;
        await finishStream(current, current.handle);
      }
      return;
    }
    const recorder = current.recorder;
    if (!recorder) {
      // Still opening the microphone: nothing to transcribe.
      cancel();
      return;
    }
    const duration = (performance.now() - current.startedAt) / 1000;
    const stopped = stopRecorder(recorder);
    stopTracks(current.stream);
    setStream(null);
    setCancelling(false);
    setStatus("transcribing");
    await stopped;
    if (session.current !== current) return;

    const audio = new Blob(current.chunks, {
      type: recorder.mimeType || current.chunks[0]?.type || "audio/webm",
    });
    const { signal } = current.controller;
    try {
      await onTranscribe?.({ audio, duration, signal });
    } catch (error) {
      if (signal.aborted || session.current !== current) return;
      session.current = null;
      focusTarget.current = "trigger";
      setStatus("idle");
      onError?.(error);
      return;
    }
    if (signal.aborted || session.current !== current) return;
    session.current = null;
    focusTarget.current = "field";
    setStatus("ready");
  };

  const endWithoutSpeech = () => {
    const current = session.current;
    if (!current) return;
    session.current = null;
    current.controller.abort();
    release(current);
    focusTarget.current = "retry";
    setStatus("no-speech");
  };

  function cancel() {
    const current = session.current;
    session.current = null;
    holding.current = false;
    setCancelling(false);
    if (current) {
      current.controller.abort();
      release(current);
    }
    focusTarget.current = "trigger";
    setStatus("idle");
    onCancel?.();
  }

  const retry = () => {
    if (mode === "hold") {
      focusTarget.current = "trigger";
      setStatus("idle");
      return;
    }
    void start();
  };

  const holdStart = () => {
    if (disabled || holding.current) return;
    holding.current = true;
    setCancelling(false);
    void start();
  };

  const holdEnd = (commit: boolean) => {
    if (!holding.current) return;
    holding.current = false;
    setCancelling(false);
    if (!session.current) return;
    if (commit && (session.current.recorder || session.current.handle)) {
      void confirm();
    } else cancel();
  };

  // Clean up on unmount: abort the transcription, stop the recorder and mic.
  useEffect(
    () => () => {
      const current = session.current;
      session.current = null;
      if (current) {
        current.controller.abort();
        if (current.recorder && current.recorder.state !== "inactive") {
          current.recorder.stop();
        }
        stopTracks(current.stream);
      }
    },
    [],
  );

  // A hold ends if the window loses focus or the page hides.
  const endHold = useEffectEvent(() => holdEnd(false));
  useEffect(() => {
    if (mode !== "hold") return;
    const onBlur = () => endHold();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") endHold();
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [mode]);

  // maxDuration stops and transcribes.
  const confirmEvent = useEffectEvent(() => void confirm());
  useEffect(() => {
    if (ownStatus !== "recording" || !maxDuration || startedAt === null) {
      return;
    }
    const id = window.setTimeout(
      () => confirmEvent(),
      Math.max(0, startedAt + maxDuration * 1000 - Date.now()),
    );
    return () => window.clearTimeout(id);
  }, [ownStatus, maxDuration, startedAt]);

  // Silence: track an adaptive noise floor; speech is well above it. The
  // last three seconds count down, then it confirms (or turns no-speech).
  useAudioLevels(
    silenceTimeout !== undefined && ownStatus === "recording" ? stream : null,
    (levels) => {
      if (silenceTimeout === undefined) return;
      const level = levels[0] ?? 0;
      const now = performance.now();
      const state = silence.current;
      if (state.fired) return;
      state.floor =
        state.floor < 0 || level < state.floor
          ? level
          : state.floor + (level - state.floor) * 0.0005;
      if (
        level > Math.max(SPEECH_MIN_LEVEL, state.floor + SPEECH_ABOVE_FLOOR)
      ) {
        state.last = now;
        state.heard = true;
      }
      const remaining = silenceTimeout - (now - state.last);
      if (remaining <= 0) {
        state.fired = true;
        if (state.heard) void confirm();
        else endWithoutSpeech();
        return;
      }
      const next =
        remaining <= COUNTDOWN_MS ? Math.ceil(remaining / 1000) : null;
      if (next !== countdownRef.current) {
        countdownRef.current = next;
        setCountdown(next);
      }
    },
    { bands: 1, smoothing: 0.5 },
  );

  // Finish the enter or exit once its transitions end.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || (!entering && !exiting)) return;
    return afterTransitions(root, () => {
      if (exiting) {
        setExiting(false);
        setBarStatus(lastStatus);
      } else {
        setEntering(false);
      }
    });
  }, [entering, exiting, lastStatus]);

  // A toggle capsule's shell grows from the trigger's width to the bar's.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || variant !== "capsule" || mode !== "toggle") return;
    const trigger = triggerRef.current;
    if (trigger && !isActiveStatus(barStatus)) {
      root.style.setProperty("--_rest-width", `${trigger.offsetWidth}px`);
    }
    const bar = barRef.current;
    if (bar && isActiveStatus(barStatus) && !exiting) {
      root.style.setProperty("--_open-width", `${bar.offsetWidth}px`);
    }
  }, [variant, mode, barStatus, exiting]);

  // Focus follows the session: Confirm once recording, a notice's Retry, the
  // end of the field's text after a transcript, the trigger after Cancel.
  useEffect(() => {
    const target = focusTarget.current;
    const root = rootRef.current;
    if (!target || !root) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && !root.contains(focused)) {
      focusTarget.current = null;
      return;
    }
    // Streaming keeps focus in the text field while it is there (typing
    // then dictating, Escape from the field); touch keyboards stay down.
    if (
      streaming &&
      target !== "retry" &&
      focused &&
      fieldRef.current?.contains(focused)
    ) {
      focusTarget.current = null;
      return;
    }
    if (target === "confirm" && status !== "recording") return;
    if (target === "retry" && !isNotice(status)) return;
    focusTarget.current = null;
    if (target === "confirm") confirmRef.current?.focus();
    else if (target === "retry") retryRef.current?.focus();
    else if (target === "field" && focusFieldEnd(fieldRef.current, streaming)) {
      return;
    } else triggerRef.current?.focus();
  }, [status, streaming]);

  const notifyStatus = useEffectEvent((next: SpeechInputState) =>
    onStatusChange?.(next),
  );
  useEffect(() => {
    if (changed) notifyStatus(status);
  }, [status, changed]);

  const defaultAnnouncement = changed
    ? announcementText(t, status, streaming)
    : "";
  const announcement = statusLabel
    ? statusLabel({ status, countdown, defaultLabel: defaultAnnouncement }) ||
      defaultAnnouncement
    : defaultAnnouncement;

  const context: SpeechInputContextValue = {
    status,
    barStatus,
    variant,
    color,
    mode,
    streaming,
    disabled,
    isEntering: entering,
    isExiting: exiting,
    countdown: status === "recording" ? countdown : null,
    startedAt,
    maxDuration,
    stream,
    statusLabel,
    start: () => void start(),
    confirm: () => void confirm(),
    cancel,
    retry,
    holdStart,
    holdEnd,
    setCancelling,
    triggerRef,
    confirmRef,
    retryRef,
    fieldRef,
    barRef,
  };

  const values: SpeechInputRenderProps = {
    status,
    isActive: active,
    isExiting: exiting,
    isRecording: status === "recording",
    isTranscribing: status === "transcribing",
  };

  return (
    <SpeechInputContext value={context}>
      <div
        ref={rootRef}
        data-slot="speech-input"
        data-status={status}
        data-variant={variant}
        data-color={color}
        data-mode={mode}
        data-streaming={streaming || undefined}
        data-disabled={disabled || undefined}
        data-changed={changed || undefined}
        data-entering={entering || undefined}
        data-exiting={exiting || undefined}
        data-cancelling={cancelling || undefined}
        className={cn("speech-input", className)}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (
            event.key === "Escape" &&
            !event.defaultPrevented &&
            (session.current || isActiveStatus(ownStatus))
          ) {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }
        }}
        {...props}
      >
        {typeof children === "function" ? children(values) : children}
        <span
          data-slot="speech-input-announcer"
          role="status"
          className="sr-only"
        >
          {announcement}
        </span>
      </div>
    </SpeechInputContext>
  );
}

// ---------------------------------------------------------------------------
// Trigger and its shortcut

interface Shortcut {
  key: string;
  mod: boolean;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
}

function parseShortcut(value: string): Shortcut {
  const parts = value
    .toLowerCase()
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
  const key = parts.at(-1) ?? "";
  const has = (...names: string[]) => names.some((n) => parts.includes(n));
  return {
    key: key === "space" ? " " : key,
    mod: has("mod"),
    ctrl: has("ctrl", "control"),
    meta: has("meta", "cmd", "command"),
    shift: has("shift"),
    alt: has("alt", "option"),
  };
}

function isApple() {
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

function eventKey(event: KeyboardEvent) {
  if (event.code === "Space") return " ";
  if (event.code.startsWith("Key")) return event.code.slice(3).toLowerCase();
  if (event.code.startsWith("Digit")) return event.code.slice(5);
  return event.key.toLowerCase();
}

function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut) {
  const apple = isApple();
  const meta = shortcut.meta || (shortcut.mod && apple);
  const ctrl = shortcut.ctrl || (shortcut.mod && !apple);
  return (
    event.metaKey === meta &&
    event.ctrlKey === ctrl &&
    event.shiftKey === shortcut.shift &&
    event.altKey === shortcut.alt &&
    eventKey(event) === shortcut.key
  );
}

// `aria-keyshortcuts`; `mod` lists both the Meta and the Control combo.
function ariaShortcut(shortcut: Shortcut) {
  const key =
    shortcut.key === " "
      ? "Space"
      : shortcut.key.length === 1
        ? shortcut.key.toUpperCase()
        : shortcut.key.charAt(0).toUpperCase() + shortcut.key.slice(1);
  const combo = (meta: boolean, ctrl: boolean) =>
    [
      meta && "Meta",
      ctrl && "Control",
      shortcut.alt && "Alt",
      shortcut.shift && "Shift",
      key,
    ]
      .filter(Boolean)
      .join("+");
  if (shortcut.mod) {
    return `${combo(true, shortcut.ctrl)} ${combo(shortcut.meta, true)}`;
  }
  return combo(shortcut.meta, shortcut.ctrl);
}

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target instanceof HTMLTextAreaElement ||
      (target instanceof HTMLInputElement &&
        !["button", "checkbox", "radio", "range", "submit"].includes(
          target.type,
        )))
  );
}

// When two instances share a combo, the first mounted takes it.
const claimedShortcuts = new Map<string, symbol>();

function useShortcut(
  shortcut: string | undefined,
  onPress: () => void,
  onRelease: () => void,
) {
  const press = useEffectEvent(onPress);
  const releaseHold = useEffectEvent(onRelease);
  useEffect(() => {
    if (!shortcut) return;
    const parsed = parseShortcut(shortcut);
    const id = ariaShortcut(parsed);
    const token = Symbol(id);
    if (!claimedShortcuts.has(id)) claimedShortcuts.set(id, token);
    let down = false;

    const onKeyDown = (event: KeyboardEvent) => {
      if (claimedShortcuts.get(id) !== token || event.isComposing) return;
      if (!matchesShortcut(event, parsed)) return;
      // In text fields, only combos with mod, ctrl or meta apply.
      if (
        isEditable(event.target) &&
        !parsed.mod &&
        !parsed.ctrl &&
        !parsed.meta
      ) {
        return;
      }
      event.preventDefault();
      if (event.repeat || down) return;
      down = true;
      press();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!down) return;
      const key = eventKey(event);
      const modifier =
        (event.key === "Meta" && (parsed.meta || parsed.mod)) ||
        (event.key === "Control" && (parsed.ctrl || parsed.mod)) ||
        (event.key === "Shift" && parsed.shift) ||
        (event.key === "Alt" && parsed.alt);
      if (key !== parsed.key && !modifier) return;
      down = false;
      releaseHold();
    };
    const onBlur = () => {
      down = false;
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      if (claimedShortcuts.get(id) === token) claimedShortcuts.delete(id);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [shortcut]);
  return shortcut ? ariaShortcut(parseShortcut(shortcut)) : undefined;
}

function SpeechInputTrigger({
  shortcut,
  children,
  className,
  onClick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onKeyDown,
  onKeyUp,
  onContextMenu,
  "aria-label": ariaLabel,
  ref,
  ...props
}: Omit<
  ComponentProps<typeof Toggle>,
  "pressed" | "defaultPressed" | "onPressedChange" | "variant" | "size"
> & {
  /**
   * Presses the trigger from anywhere on the page, such as
   * `"mod+shift+space"`. Holds in hold mode, toggles in toggle mode. In text
   * fields it needs mod, ctrl, or meta.
   */
  shortcut?: string;
}) {
  const context = useSpeechInput();
  const t = useTranslations("ui.speechInput");
  const { status, mode, variant, disabled, streaming } = context;
  const hold = mode === "hold";
  // A press already handled as a hold, so its click is ignored.
  const handled = useRef(false);
  const idle = !isActiveStatus(status) && status !== "requesting";
  // Streaming hands its slot to Confirm only while listening or finishing;
  // a notice keeps the microphone in place.
  const hidden = streaming
    ? status === "recording" || status === "transcribing"
    : !hold && isActiveStatus(status);

  const toggle = () => {
    if (status === "recording") context.confirm();
    else if (status === "requesting") context.cancel();
    else if (idle || isNotice(status)) context.start();
  };

  const keyshortcuts = useShortcut(
    shortcut,
    () => (hold ? context.holdStart() : toggle()),
    () => {
      if (hold) context.holdEnd(true);
    },
  );

  const endPress = (commit: boolean) => {
    context.holdEnd(commit);
    window.setTimeout(() => {
      handled.current = false;
    });
  };

  return (
    <Toggle
      // A tooltip (or you) may pass a ref too: both get the element.
      ref={(element: HTMLButtonElement | null) => {
        context.triggerRef.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      variant="ghost"
      size={children === undefined ? "icon" : "default"}
      pressed={
        hold || streaming
          ? status === "recording" || status === "requesting"
          : false
      }
      disabled={disabled}
      aria-label={
        ariaLabel ?? (children === undefined ? t("dictate") : undefined)
      }
      aria-keyshortcuts={keyshortcuts}
      tabIndex={hidden ? -1 : undefined}
      className={cn(
        variant === "capsule" &&
          "h-(--speech-input-height) min-w-(--speech-input-height) md:h-(--speech-input-height)",
        variant === "capsule" &&
          children === undefined &&
          "size-(--speech-input-height) md:size-(--speech-input-height)",
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (handled.current) {
          handled.current = false;
          return;
        }
        // A press that can't hold (a screen reader's, Enter) toggles.
        toggle();
      }}
      onPointerDown={(event) => {
        onPointerDown?.(event);
        if (!hold || disabled || event.button !== 0 || !event.isPrimary) {
          return;
        }
        handled.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        context.holdStart();
      }}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        if (!hold || !handled.current) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const inside =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom;
        context.setCancelling(!inside);
      }}
      onPointerUp={(event) => {
        onPointerUp?.(event);
        if (!hold || !handled.current) return;
        const rect = event.currentTarget.getBoundingClientRect();
        endPress(
          event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom,
        );
      }}
      onPointerCancel={(event) => {
        onPointerCancel?.(event);
        if (hold && handled.current) endPress(false);
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (!hold || event.key !== " ") return;
        event.preventDefault();
        if (event.repeat || handled.current) return;
        handled.current = true;
        context.holdStart();
      }}
      onKeyUp={(event) => {
        onKeyUp?.(event);
        if (!hold || event.key !== " ") return;
        event.preventDefault();
        if (handled.current) endPress(true);
      }}
      onContextMenu={(event) => {
        onContextMenu?.(event);
        // A long press on touch screens is a hold, not a menu.
        if (hold) event.preventDefault();
      }}
      {...props}
      // After the spread: a tooltip's trigger passes its own slot, and the
      // styles find the trigger by this one.
      data-slot="speech-input-trigger"
      data-hidden={hidden || undefined}
    >
      {children ??
        (disabled ? (
          <MicOffIcon data-slot="speech-input-trigger-icon" />
        ) : (
          <MicIcon data-slot="speech-input-trigger-icon" />
        ))}
    </Toggle>
  );
}

// ---------------------------------------------------------------------------
// Bar and its parts

function SpeechInputBar({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  const context = useSpeechInput();
  const shown = context.barStatus;
  const waveform: Partial<WaveformProps> = {
    stream: context.stream,
    state:
      shown === "transcribing"
        ? "processing"
        : shown === "recording"
          ? "listening"
          : "idle",
    size: "sm",
    color: context.color,
    className: "w-auto min-w-(--speech-input-waveform-min) flex-1",
  };
  const element = useRender({
    defaultTagName: "div",
    ref: context.barRef,
    props: mergeProps<"div">(
      {
        inert: context.isExiting || undefined,
        className: cn(
          "flex min-w-0 items-center gap-(--speech-input-gap)",
          className,
        ),
      },
      props,
    ),
    render,
    // Entering and exiting sit on the bar too: its `@starting-style` must
    // match in the same update that shows it.
    state: {
      slot: "speech-input-bar",
      status: shown,
      hidden: !isActiveStatus(shown) || undefined,
      entering: context.isEntering || undefined,
      exiting: context.isExiting || undefined,
    },
  });
  return (
    <SpeechInputBarContext value={true}>
      <WaveformParentContext value={waveform}>{element}</WaveformParentContext>
    </SpeechInputBarContext>
  );
}

function SpeechInputIndicator({ className, ...props }: ComponentProps<"span">) {
  const status = usePartStatus();
  return (
    <span
      aria-hidden
      data-slot="speech-input-indicator"
      data-recording={status === "recording" || undefined}
      data-hidden={status !== "recording" || undefined}
      className={cn(
        "size-(--speech-input-indicator-size) shrink-0 rounded-full bg-danger",
        className,
      )}
      {...props}
    />
  );
}

// Your text beside the dot, such as "REC". Readable but never announced, so
// the status is announced once.
function SpeechInputLabel({ className, ...props }: ComponentProps<"span">) {
  const status = usePartStatus();
  return (
    <span
      data-slot="speech-input-label"
      data-hidden={status !== "recording" || undefined}
      className={cn(
        "shrink-0 text-xs font-medium whitespace-nowrap text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function SpeechInputTimer({
  className,
  children,
  ...props
}: ComponentProps<"span">) {
  const context = useSpeechInput();
  const locale = useLocale();
  const status = usePartStatus();
  const { startedAt, maxDuration } = context;
  const [now, setNow] = useState(0);
  const running = status === "recording" && startedAt !== null;

  useEffect(() => {
    if (!running) return;
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [running]);

  const elapsed =
    startedAt === null ? 0 : Math.max(0, Math.floor((now - startedAt) / 1000));
  const limit =
    maxDuration !== undefined && maxDuration - elapsed <= 10 && running;

  return (
    <span
      role="timer"
      data-slot="speech-input-timer"
      data-limit={limit || undefined}
      data-hidden={status !== "recording" || undefined}
      className={cn(
        "shrink-0 text-(length:--speech-input-text-size) leading-(--speech-input-text-leading) font-medium whitespace-nowrap text-foreground tabular-nums",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          {formatTime(elapsed, locale)}
          {limit && maxDuration !== undefined ? (
            <span
              data-slot="speech-input-timer-limit"
              className="text-muted-foreground"
            >
              {` / ${formatTime(maxDuration, locale)}`}
            </span>
          ) : null}
        </>
      )}
    </span>
  );
}

function SpeechInputStatus({
  statusLabel: statusLabelProp,
  className,
  children,
  ...props
}: ComponentProps<"span"> & {
  /** Replaces the text, keeping the icon. Return `defaultLabel` to keep it. */
  statusLabel?: StatusLabel;
}) {
  const context = useSpeechInput();
  const status = usePartStatus();
  const t = useTranslations("ui.speechInput");
  const countdown = status === "recording" ? context.countdown : null;
  const defaultLabel =
    countdown !== null
      ? t("stoppingIn", { countdown })
      : context.streaming && status === "transcribing"
        ? t("finishingStatus")
        : statusText(t, status);
  const statusLabel = statusLabelProp ?? context.statusLabel;
  const label =
    (statusLabel && statusLabel({ status, countdown, defaultLabel })) ||
    defaultLabel;
  const notice = isNotice(status);
  const hidden = !(status === "transcribing" || notice || countdown !== null);
  const Icon =
    status === "no-speech" ? CircleAlertIcon : notice ? MicOffIcon : undefined;

  return (
    <span
      data-slot="speech-input-status"
      data-hidden={hidden || undefined}
      className={cn(
        "inline-flex min-w-0 shrink items-center gap-2 text-(length:--speech-input-text-size) leading-(--speech-input-text-leading) font-medium whitespace-nowrap text-muted-foreground",
        notice && "text-balance whitespace-normal text-foreground",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          {Icon ? (
            <Icon
              aria-hidden
              data-slot="speech-input-status-icon"
              className={cn(
                "size-4 shrink-0",
                status === "denied" && "text-danger",
              )}
            />
          ) : null}
          <span
            data-slot="speech-input-status-text"
            className={cn(
              "truncate",
              notice && "text-balance whitespace-normal",
            )}
          >
            {label}
          </span>
        </>
      )}
    </span>
  );
}

function SpeechInputRetryButton({
  className,
  children,
  onClick,
  ...props
}: ComponentProps<typeof Button>) {
  const context = useSpeechInput();
  const t = useTranslations("ui.speechInput");
  const tActions = useTranslations("common.actions");
  const status = usePartStatus();
  return (
    <Button
      ref={context.retryRef}
      data-slot="speech-input-retry-button"
      data-hidden={!isNotice(status) || undefined}
      variant="secondary"
      size="sm"
      className={cn("shrink-0", className)}
      onClick={(event) => {
        onClick?.(event);
        context.retry();
      }}
      {...props}
    >
      {children ??
        (status === "denied" ? t("allowMicrophone") : tActions("retry"))}
    </Button>
  );
}

function SpeechInputCancelButton({
  className,
  children,
  onClick,
  "aria-label": ariaLabel,
  ...props
}: ComponentProps<typeof Button>) {
  const context = useSpeechInput();
  const t = useTranslations("ui.speechInput");
  const status = usePartStatus();
  const notice = isNotice(status);
  const shown =
    (status === "recording" && context.mode !== "hold") ||
    status === "transcribing" ||
    (notice && context.variant === "composer");
  return (
    <Button
      data-slot="speech-input-cancel-button"
      data-hidden={!shown || undefined}
      variant="ghost"
      size="icon"
      aria-label={ariaLabel ?? (notice ? t("dismiss") : t("cancelDictation"))}
      className={cn("shrink-0 text-muted-foreground", className)}
      onClick={(event) => {
        onClick?.(event);
        context.cancel();
      }}
      {...props}
    >
      {children ?? <XIcon aria-hidden data-slot="speech-input-cancel-icon" />}
    </Button>
  );
}

function StopIcon(props: ComponentProps<"svg">) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden {...props}>
      <rect x="1.5" y="1.5" width="13" height="13" rx="3" />
    </svg>
  );
}

const confirmIconClass =
  "[grid-area:1/1] [transition:opacity_var(--speech-input-status-duration)_var(--speech-input-exit-ease),scale_var(--speech-input-status-duration)_var(--speech-input-exit-ease)] data-hidden:scale-50 data-hidden:opacity-0 motion-reduce:data-hidden:scale-100";

function SpeechInputConfirmButton({
  className,
  children,
  onClick,
  "aria-label": ariaLabel,
  ...props
}: ComponentProps<typeof Button>) {
  const context = useSpeechInput();
  const t = useTranslations("ui.speechInput");
  const status = usePartStatus();
  const counting = status === "recording" && context.countdown !== null;
  // Streaming keeps it in the trigger's slot while the last words arrive.
  const finishing = context.streaming && status === "transcribing";
  return (
    <Button
      ref={context.confirmRef}
      data-slot="speech-input-confirm-button"
      data-hidden={(status !== "recording" && !finishing) || undefined}
      data-countdown={counting || undefined}
      data-finishing={finishing || undefined}
      size="icon"
      aria-label={
        ariaLabel ??
        (finishing
          ? t("finishingDictation")
          : context.streaming
            ? t("stopDictation")
            : t("stopRecording"))
      }
      // Not `disabled`: focus stays on it while it spins.
      aria-disabled={finishing || undefined}
      className={cn(
        "grid shrink-0 grid-flow-col place-items-center",
        className,
      )}
      onClick={(event) => {
        onClick?.(event);
        if (!finishing) context.confirm();
      }}
      {...props}
    >
      {children ?? (
        <>
          <StopIcon
            data-slot="speech-input-confirm-icon"
            data-hidden={counting || finishing || undefined}
            className={confirmIconClass}
          />
          <CheckIcon
            aria-hidden
            data-slot="speech-input-confirm-icon"
            data-hidden={!counting || undefined}
            className={confirmIconClass}
          />
          {context.streaming ? (
            <span
              data-slot="speech-input-confirm-icon"
              data-hidden={!finishing || undefined}
              className={cn(confirmIconClass, "inline-flex")}
            >
              <Spinner size="sm" color="current" />
            </span>
          ) : null}
        </>
      )}
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Field

/**
 * Your text field, or what the bar takes the place of. It stays mounted: while
 * the bar shows it is inert and fades out, and it fades back as the bar
 * starts leaving. Render it as `PromptInputContent` with
 * `render={<PromptInputContent />}`.
 */
function SpeechInputField({
  className,
  render,
  inert,
  ...props
}: useRender.ComponentProps<"div"> & {
  /** Keeps focus and the pointer out of the field (default: while the bar shows). */
  inert?: boolean;
}) {
  const context = useSpeechInput();
  // Streaming types into the field: it never steps aside.
  const hidden = !context.streaming && isActiveStatus(context.status);
  return useRender({
    defaultTagName: "div",
    ref: context.fieldRef,
    props: mergeProps<"div">(
      {
        inert: (inert ?? hidden) || undefined,
        className,
      },
      props,
    ),
    render,
    state: {
      slot: "speech-input-field",
      hidden: hidden || undefined,
    },
  });
}

/**
 * Streaming: what the bar takes the place of while it shows, such as a
 * composer's toolbar start, in the same grid cell as the bar. Like the
 * field in the batch composer, it stays mounted, inert and faded while the
 * bar shows. Render it as your element with `render`.
 */
function SpeechInputIdle({
  className,
  render,
  ...props
}: useRender.ComponentProps<"div">) {
  const context = useSpeechInput();
  const hidden = isActiveStatus(context.status);
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">({ inert: hidden || undefined, className }, props),
    render,
    state: {
      slot: "speech-input-idle",
      hidden: hidden || undefined,
    },
  });
}

export {
  SpeechInput,
  SpeechInputBar,
  SpeechInputCancelButton,
  type SpeechInputColor,
  SpeechInputConfirmButton,
  SpeechInputField,
  SpeechInputIdle,
  SpeechInputIndicator,
  SpeechInputLabel,
  type SpeechInputMode,
  type SpeechInputRecording,
  type SpeechInputRenderProps,
  SpeechInputRetryButton,
  type SpeechInputState,
  SpeechInputStatus,
  type SpeechInputStatusLabelProps,
  type SpeechInputStreamHandle,
  type SpeechInputStreamSession,
  SpeechInputTimer,
  SpeechInputTrigger,
  type SpeechInputVariant,
  useSpeechInput,
};
