"use client";

import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type {
  SpeechInputState,
  SpeechInputStreamHandle,
  SpeechInputStreamSession,
} from "@/components/ui/speech-input";
import type { Messages } from "@/i18n/messages";
import {
  type AudioCapture,
  speechConstraints,
  startAudioCapture,
} from "@/lib/dictation/audio-capture";
import {
  type DictationClient,
  DictationRefusedError,
} from "@/lib/dictation/client";
import type { DictationSession } from "@/lib/dictation/protocol";
import {
  type DictationView,
  dictationView,
  spliceDictation,
} from "@/lib/dictation/splice";
import {
  DictationStreamError,
  EMPTY_TRANSCRIPT,
  type Transcript,
  type TranscriptStream,
} from "@/lib/dictation/transcript";
import { log } from "@/lib/log";

/*
 * Live dictation into the composer: one session per press of the mic.
 *
 *   click → microphone (AudioContext made inside the click, for Safari)
 *         → capture starts at once (audio is kept while the session opens)
 *         → POST /api/dictation/sessions → stream to the provider
 *         → words: final text goes into the message through
 *           `onValueChange` (so the saved draft never holds provisional
 *           words), provisional words only into the mirror (`view`)
 *         → Stop / maxSeconds / 10 s without new words → flush → caret
 *           after the words → end route
 *
 * The microphone is the one chosen in this browser (`deviceId`, resolved
 * by `useDictationMicrophone`), else the system default. Choosing another
 * while dictating (`switchMicrophone`) opens it, captures it on the same
 * AudioContext into the same provider stream, then closes the old one: no
 * new session, no gap in the words. If nothing has been heard 3 s after
 * the stream opened, `nudge` turns on for a few seconds: the composer
 * points at the microphone menu (the wrong microphone is the usual cause).
 * Only at the start: a pause mid-sentence never shows it.
 *
 * Every session that was opened is ended (`…/end`, keepalive) exactly when
 * it stops: Stop, Cancel, an error, unmount or `pagehide`. Cancel puts the
 * message and selection back as they were. The session lives in refs and
 * a tiny store: provisional words re-render the mirror only, never the
 * composer.
 */

/** Stop listening after this long without a new word (the user pays by time). */
const IDLE_MS = 10_000;
/** Finish this long before the provider's limit, so the flush still lands. */
const FINISH_MARGIN_S = 5;
/** Audio kept while the session opens: about 30 s of 16 kHz PCM16. */
const MAX_PENDING_BYTES = 30 * 16_000 * 2;
/** Nothing heard this long after the stream opened: suggest another microphone. */
const NUDGE_AFTER_MS = 3000;
/** How long the suggestion stays if nothing else hides it. */
const NUDGE_SHOWN_MS = 6000;

export interface DictationAlert {
  kind: "out-of-credits" | "rate-limited" | "paused" | "network" | "generic";
  /** The heading: `chat.dictation.titles.<title>`. */
  title: keyof Messages["chat"]["dictation"]["titles"];
  /** The sentence under it: `chat.dictation.reasons.<reason>`. */
  reason: keyof Messages["chat"]["dictation"]["reasons"];
  retryAfter?: number;
  /** Starting again may work (not for credits, limits or a pause). */
  retryable: boolean;
}

/** The mirror's text while dictating; null otherwise. */
export class DictationViewStore {
  private view: DictationView | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly get = (): DictationView | null => this.view;

  set(view: DictationView | null) {
    this.view = view;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

interface Active {
  before: string;
  after: string;
  original: string;
  selection: [number, number];
  context: AudioContext | null;
  controls: SpeechInputStreamSession | null;
  capture: AudioCapture | null;
  /** Where captured audio goes: the provider stream, or `pending`. */
  send: (chunk: ArrayBuffer) => void;
  /** A microphone switch in progress (switches run one after another). */
  switching: Promise<void> | null;
  opening: Promise<DictationSession> | null;
  session: DictationSession | null;
  stream: TranscriptStream | null;
  pending: ArrayBuffer[];
  pendingBytes: number;
  transcript: Transcript;
  heard: boolean;
  idle?: ReturnType<typeof setTimeout>;
  nudge?: ReturnType<typeof setTimeout>;
  /** Torn down (capture, stream and audio closed). */
  ended: boolean;
  /** The end route was called. */
  closed: boolean;
  /** Finished, failed or found silent: Cancel no longer restores. */
  settled: boolean;
}

class PageHiddenError extends Error {
  constructor() {
    super("The page was closed while dictating.");
    this.name = "PageHiddenError";
  }
}

function abortError() {
  return new DOMException("Dictation was cancelled.", "AbortError");
}

const REFUSAL: Record<
  DictationRefusedError["code"],
  Pick<DictationAlert, "kind" | "title" | "retryable">
> = {
  "out-of-credits": {
    kind: "out-of-credits",
    title: "outOfCredits",
    retryable: false,
  },
  "rate-limit": { kind: "rate-limited", title: "rateLimited", retryable: true },
  paused: { kind: "paused", title: "paused", retryable: false },
  unavailable: { kind: "generic", title: "unavailable", retryable: true },
};

/**
 * What the user is told when a session could not start or broke, as
 * message keys: `DictationAlertBlock` says it in the viewer's language.
 */
function alertFor(error: unknown): DictationAlert | null {
  if (error instanceof DictationRefusedError) {
    return {
      ...REFUSAL[error.code],
      // The server never reached: say so instead of "not available".
      ...(error.reason === "connectionFailed"
        ? { kind: "network" as const, title: "couldNotStart" as const }
        : {}),
      reason: error.reason,
      retryAfter: error.retryAfter,
    };
  }
  if (error instanceof PageHiddenError) {
    return null;
  }
  if (error instanceof DictationStreamError) {
    return {
      kind: "network",
      title: "stopped",
      reason:
        error.type === "max_duration_reached" ? "timeLimit" : "connectionLost",
      retryable: true,
    };
  }
  if (error instanceof DOMException && error.name === "AbortError") {
    return null;
  }
  return {
    kind: "generic",
    title: "couldNotStart",
    reason: "microphoneProblem",
    retryable: true,
  };
}

/** The device, or the system default when that device is gone or busy. */
function openMicrophone(deviceId: string | null): Promise<MediaStream> {
  const media = navigator.mediaDevices;
  if (!media?.getUserMedia) {
    return Promise.reject(
      new DOMException("No microphone is available.", "NotFoundError"),
    );
  }
  const opening = media.getUserMedia(speechConstraints(deviceId));
  if (!deviceId) {
    return opening;
  }
  return opening.catch((error: unknown) => {
    const name = error instanceof Error ? error.name : "";
    if (
      name === "OverconstrainedError" ||
      name === "NotFoundError" ||
      name === "NotReadableError"
    ) {
      return media.getUserMedia(speechConstraints(null));
    }
    throw error;
  });
}

function stopTracks(stream: MediaStream) {
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

function createContext(): AudioContext | null {
  try {
    return new AudioContext({ latencyHint: "interactive" });
  } catch {
    return null;
  }
}

/** A state to show without a microphone (stories, screenshots). */
export interface DictationPreview {
  status: SpeechInputState;
  view?: DictationView;
  alert?: DictationAlert;
  /** The "not hearing anything" suggestion. */
  nudge?: boolean;
}

export interface UseDictationOptions {
  value: string;
  onValueChange: (value: string) => void;
  /** Sends the message (after a dictation that Send or Enter finished). */
  onSubmit: () => void;
  /** Holds the message field (its textarea is found inside). */
  fieldRef: RefObject<HTMLElement | null>;
  client: DictationClient;
  /** The chosen microphone present now; null for the system default. */
  deviceId: string | null;
  /** A session was ended on the server: its credits are charged. */
  onSessionEnd?: () => void;
  /** Stands in for `getUserMedia` (stories). */
  getStream?: (deviceId: string | null) => Promise<MediaStream>;
  preview?: DictationPreview;
}

export function useDictation(options: UseDictationOptions) {
  const { client, fieldRef, preview } = options;
  const textarea = () =>
    fieldRef.current?.querySelector<HTMLTextAreaElement>("textarea") ?? null;
  const [store] = useState(() => {
    const created = new DictationViewStore();
    if (preview?.view) {
      created.set(preview.view);
    }
    return created;
  });
  const [ownStatus, setStatus] = useState<SpeechInputState>("idle");
  const status = preview?.status ?? ownStatus;
  const [ownAlert, setAlert] = useState<DictationAlert | null>(null);
  const alert = preview?.alert ?? ownAlert;
  const [maxDuration, setMaxDuration] = useState<number | undefined>();
  const [ownNudge, setNudge] = useState(false);
  const nudge = preview?.nudge ?? ownNudge;
  const activeRef = useRef<Active | null>(null);
  const lastRef = useRef<Active | null>(null);
  const sendAfterRef = useRef(false);

  const readValue = useEffectEvent(() => options.value);
  const writeValue = useEffectEvent((next: string) => {
    if (next !== options.value) {
      options.onValueChange(next);
    }
  });
  const submit = useEffectEvent(() => options.onSubmit());
  const sessionEnded = useEffectEvent(() => options.onSessionEnd?.());
  const openStream = useEffectEvent((deviceId: string | null) =>
    (options.getStream ?? openMicrophone)(deviceId),
  );
  const chosenDevice = useEffectEvent(() => options.deviceId);

  function closeOnServer(active: Active) {
    if (active.closed) {
      return;
    }
    active.closed = true;
    const end = (session: DictationSession) =>
      client.close(session.id).then(() => sessionEnded());
    if (active.session) {
      void end(active.session);
    } else if (active.opening) {
      // Opened after it was dropped: end it as soon as it exists.
      active.opening.then(end, () => undefined);
    }
  }

  function hideNudge(active: Active) {
    clearTimeout(active.nudge);
    active.nudge = undefined;
    setNudge(false);
  }

  /**
   * Stops everything the session holds and ends it on the server. After a
   * finish the mirror stays (`keepView`) until the field is back, so the
   * text never blinks out between the two.
   */
  function teardown(active: Active, keepView = false) {
    if (active.ended) {
      return;
    }
    active.ended = true;
    clearTimeout(active.idle);
    hideNudge(active);
    active.capture?.stop();
    active.stream?.cancel();
    active.pending = [];
    void active.context?.close().catch(() => undefined);
    closeOnServer(active);
    if (activeRef.current === active) {
      activeRef.current = null;
      if (!keepView) {
        store.set(null);
      }
      setMaxDuration(undefined);
    }
  }

  // Once, at the start: nothing heard since the stream opened.
  function armNudge(active: Active) {
    active.nudge = setTimeout(() => {
      if (active.ended || active.heard) {
        return;
      }
      setNudge(true);
      active.nudge = setTimeout(() => hideNudge(active), NUDGE_SHOWN_MS);
    }, NUDGE_AFTER_MS);
  }

  function armIdle(active: Active) {
    clearTimeout(active.idle);
    active.idle = setTimeout(() => {
      if (active.ended) {
        return;
      }
      if (active.heard) {
        active.controls?.finish();
      } else {
        active.settled = true;
        active.controls?.noSpeech();
      }
    }, IDLE_MS);
  }

  function update(active: Active, transcript: Transcript) {
    if (active.ended) {
      return;
    }
    const previous = active.transcript;
    active.transcript = transcript;
    if (transcript.final !== previous.final) {
      writeValue(
        spliceDictation(active.before, transcript.final, active.after).value,
      );
    }
    const spoken = (transcript.final + transcript.interim).trim();
    if (spoken !== (previous.final + previous.interim).trim()) {
      if (!active.heard && spoken.length > 0) {
        active.heard = true;
        hideNudge(active);
      }
      armIdle(active);
    }
    store.set(
      dictationView(
        active.before,
        transcript.final,
        transcript.interim,
        active.after,
      ),
    );
  }

  /** Stop, the shortcut, `maxDuration` or the idle timer: flush and keep. */
  async function finish(active: Active) {
    clearTimeout(active.idle);
    hideNudge(active);
    active.capture?.stop();
    if (active.stream) {
      await active.stream.finish();
    }
    // Cancelled while the last words were coming: Cancel put it back.
    if (active.ended) {
      return;
    }
    active.settled = true;
    const { caret } = spliceDictation(
      active.before,
      active.transcript.final,
      active.after,
    );
    teardown(active, true);
    const field = textarea();
    if (field) {
      requestAnimationFrame(() => field.setSelectionRange(caret, caret));
    }
  }

  // Called inside the click (or shortcut) that starts dictation.
  function getStream(): Promise<MediaStream> {
    setAlert(null);
    const value = readValue();
    const field = textarea();
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? value.length;
    const active: Active = {
      before: value.slice(0, start),
      after: value.slice(end),
      original: value,
      selection: [start, end],
      context: createContext(),
      controls: null,
      capture: null,
      send: () => undefined,
      switching: null,
      opening: null,
      session: null,
      stream: null,
      pending: [],
      pendingBytes: 0,
      transcript: EMPTY_TRANSCRIPT,
      heard: false,
      ended: false,
      closed: false,
      settled: false,
    };
    if (activeRef.current) {
      teardown(activeRef.current);
    }
    activeRef.current = active;
    lastRef.current = active;
    return openStream(chosenDevice()).catch((error: unknown) => {
      active.settled = true;
      teardown(active);
      throw error;
    });
  }

  async function onStream(
    controls: SpeechInputStreamSession,
  ): Promise<SpeechInputStreamHandle> {
    const active = activeRef.current;
    if (!active || active.ended) {
      throw abortError();
    }
    active.controls = controls;
    controls.signal.addEventListener("abort", () => teardown(active), {
      once: true,
    });
    store.set(dictationView(active.before, "", "", active.after));
    if (!active.context) {
      throw new DOMException("Web Audio is unavailable.", "NotSupportedError");
    }
    // Capture first: what is said while the session opens is kept.
    active.send = (chunk) => {
      if (active.stream) {
        active.stream.sendAudio(chunk);
      } else if (active.pendingBytes + chunk.byteLength <= MAX_PENDING_BYTES) {
        active.pending.push(chunk);
        active.pendingBytes += chunk.byteLength;
      }
    };
    active.capture = await startAudioCapture(
      controls.stream,
      active.context,
      (chunk) => active.send(chunk),
    );
    if (active.ended) {
      active.capture.stop();
      throw abortError();
    }
    // Opened only once the microphone is: waiting on the permission
    // prompt is never charged.
    active.opening = client.open();
    const session = await active.opening;
    active.session = session;
    if (active.ended) {
      closeOnServer(active);
      throw abortError();
    }
    setMaxDuration(Math.max(5, session.maxSeconds - FINISH_MARGIN_S));
    active.stream = client.connect(session, {
      onTranscript: (transcript) => update(active, transcript),
      onError: (error) => controls.fail(error),
    });
    for (const chunk of active.pending) {
      active.stream.sendAudio(chunk);
    }
    active.pending = [];
    armIdle(active);
    armNudge(active);
    return { finish: () => finish(active) };
  }

  /**
   * Another microphone mid-session: open it, capture it (held back until
   * it takes over), hand it to SpeechInput, then stop the old capture. If
   * it won't open, the current one keeps listening.
   */
  async function replaceMicrophone(active: Active, deviceId: string | null) {
    const { controls, context } = active;
    if (active.ended || !(active.capture && controls && context)) {
      return;
    }
    const stream = await openStream(deviceId);
    if (active.ended) {
      stopTracks(stream);
      return;
    }
    let live = false;
    let capture: AudioCapture;
    try {
      capture = await startAudioCapture(stream, context, (chunk) => {
        if (live) {
          active.send(chunk);
        }
      });
    } catch (error) {
      stopTracks(stream);
      throw error;
    }
    // Ended or finishing meanwhile: `replaceStream` stops the new tracks.
    if (active.ended || !controls.replaceStream(stream)) {
      capture.stop();
      stopTracks(stream);
      return;
    }
    active.capture?.stop();
    active.capture = capture;
    live = true;
    hideNudge(active);
  }

  /** Listen to another microphone; outside a session, nothing to do. */
  function switchMicrophone(deviceId: string | null) {
    const active = activeRef.current;
    if (!active || active.ended) {
      return;
    }
    const previous = active.switching ?? Promise.resolve();
    active.switching = previous
      .then(() => replaceMicrophone(active, deviceId))
      .catch((error: unknown) => {
        log.warn("[dictation] could not switch microphones", error);
      });
  }

  function onCancel() {
    sendAfterRef.current = false;
    const active = lastRef.current;
    if (!active || active.settled) {
      return;
    }
    active.settled = true;
    teardown(active);
    writeValue(active.original);
    const field = textarea();
    const [start, end] = active.selection;
    if (field) {
      requestAnimationFrame(() => field.setSelectionRange(start, end));
    }
  }

  function onError(error: unknown) {
    const active = lastRef.current;
    if (active) {
      active.settled = true;
      teardown(active);
    }
    // A microphone that would not open shows SpeechInput's own notice.
    if (!active?.controls) {
      return;
    }
    setAlert(alertFor(error));
  }

  function onStatusChange(next: SpeechInputState) {
    setStatus(next);
    // The field is back (editable, visible): the mirror over it can go.
    if (next !== "recording" && next !== "transcribing" && !activeRef.current) {
      store.set(null);
    }
    if (next === "ready" && sendAfterRef.current) {
      sendAfterRef.current = false;
      submit();
    } else if (next !== "recording" && next !== "transcribing") {
      sendAfterRef.current = false;
    }
  }

  /**
   * Send or Enter while dictating: finish, then send what was said. True
   * when dictation took the press.
   */
  function finishThenSend(): boolean {
    if (status === "requesting") {
      return true;
    }
    if (status !== "recording" && status !== "transcribing") {
      return false;
    }
    sendAfterRef.current = true;
    activeRef.current?.controls?.finish();
    return true;
  }

  // Leaving the page ends the session (keepalive) and stops the microphone.
  const onPageHide = useEffectEvent(() => {
    const active = activeRef.current;
    if (!active) {
      return;
    }
    if (active.controls) {
      active.controls.fail(new PageHiddenError());
    } else {
      active.settled = true;
      teardown(active);
    }
  });
  useEffect(() => {
    const hide = () => onPageHide();
    window.addEventListener("pagehide", hide);
    return () => window.removeEventListener("pagehide", hide);
  }, []);

  // Unmounted, or hidden by the chat area (`<Activity>`, a kept screen):
  // the microphone stops. Through the controls when there are any, as when
  // the page is left, so the input's own state ends too: hidden, it would
  // otherwise show as still recording when the screen comes back.
  const unmount = useEffectEvent(() => {
    const active = activeRef.current;
    if (!active) {
      return;
    }
    if (active.controls) {
      active.controls.fail(new PageHiddenError());
    } else {
      active.settled = true;
      teardown(active);
    }
  });
  useEffect(() => () => unmount(), []);

  return {
    store,
    status,
    /** Words are coming in (or the last ones are being flushed). */
    live: status === "recording" || status === "transcribing",
    alert,
    dismissAlert: () => setAlert(null),
    /** Nothing heard at the start: point at the microphone menu. */
    nudge,
    dismissNudge: () => {
      const active = activeRef.current;
      if (active) {
        hideNudge(active);
      } else {
        setNudge(false);
      }
    },
    switchMicrophone,
    finishThenSend,
    /** Finish it, keeping what was said in the field. */
    finish: () => activeRef.current?.controls?.finish(),
    speechInputProps: {
      getStream,
      onStream,
      onCancel,
      onError,
      onStatusChange,
      maxDuration,
      status: preview?.status,
    },
  };
}

export type Dictation = ReturnType<typeof useDictation>;
