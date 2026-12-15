import {
  applyTokens,
  DictationStreamError,
  EMPTY_TRANSCRIPT,
  settle,
  type Transcript,
  type TranscriptStream,
  type TranscriptStreamEvents,
  type TranscriptToken,
} from "./transcript";

/*
 * Soniox real-time transcription over a WebSocket, straight from the
 * browser with the session's single-use temporary key (docs.soniox.com,
 * read 2026-12-15):
 *
 * - The key goes in the subprotocol (`["soniox-api-key", key]`), never in a
 *   message (`api_key` in the config is deprecated). A bad key still opens
 *   the socket; an error frame follows.
 * - The first message is the JSON config; then binary PCM frames. Audio
 *   sent before the socket opens is buffered and sent after the config.
 * - Responses carry final tokens (sent once, appended) and the current
 *   provisional ones (replaced). An empty text frame asks for the rest;
 *   `finished: true` says it has all arrived, then the server closes.
 * - An error frame (`error_code`, `error_type`, `error_message`) ends it.
 *
 * Nothing identifying the user is sent: the audio and the config only.
 */

export interface SonioxStreamOptions {
  url: string;
  apiKey: string;
  model: string;
  /** From `languageHints(navigator.languages)`; may be empty. */
  languageHints: readonly string[];
  /** How long `finish()` waits for `finished` before settling (ms). */
  finishTimeoutMs?: number;
  /** For tests. */
  WebSocket?: typeof WebSocket;
}

interface SonioxResponse {
  tokens?: TranscriptToken[];
  finished?: boolean;
  error_code?: number;
  error_type?: string;
  error_message?: string;
}

// About 30 s of 16 kHz PCM16 held while the socket opens.
const MAX_BUFFERED_BYTES = 30 * 16_000 * 2;
const FINISH_TIMEOUT_MS = 5000;

/**
 * Endpoint detection finalises words at pauses, so text settles into the
 * message soon after the speaker stops. The docs' lower-latency starting
 * point: settle within 1.5 s of a pause rather than the default 2 s.
 */
function sonioxConfig(model: string, languageHints: readonly string[]) {
  return {
    model,
    audio_format: "pcm_s16le",
    sample_rate: 16_000,
    num_channels: 1,
    ...(languageHints.length > 0
      ? { language_hints: [...new Set(languageHints)] }
      : {}),
    enable_language_identification: true,
    enable_endpoint_detection: true,
    max_endpoint_delay_ms: 1500,
    endpoint_latency_adjustment_level: 2,
    endpoint_sensitivity: 0.3,
  };
}

function parse(data: unknown): SonioxResponse | null {
  if (typeof data !== "string") {
    return null;
  }
  try {
    const value: unknown = JSON.parse(data);
    return value && typeof value === "object"
      ? (value as SonioxResponse)
      : null;
  } catch {
    return null;
  }
}

type Phase = "connecting" | "open" | "finishing" | "done";

export function openSonioxStream(
  options: SonioxStreamOptions,
  events: TranscriptStreamEvents,
): TranscriptStream {
  const Socket = options.WebSocket ?? WebSocket;
  const socket = new Socket(options.url, ["soniox-api-key", options.apiKey]);
  socket.binaryType = "arraybuffer";
  let phase: Phase = "connecting";
  let transcript: Transcript = EMPTY_TRANSCRIPT;
  let buffered: ArrayBuffer[] = [];
  let bufferedBytes = 0;
  // Asked to finish before the socket opened: send the request once open.
  let finishRequested = false;
  let resolveFinish: (() => void) | null = null;
  let finishPromise: Promise<void> | null = null;
  let finishTimer: ReturnType<typeof setTimeout> | undefined;

  const emit = (next: Transcript) => {
    if (
      next.final !== transcript.final ||
      next.interim !== transcript.interim
    ) {
      transcript = next;
      events.onTranscript(next);
    }
  };

  const close = () => {
    if (
      socket.readyState === Socket.CONNECTING ||
      socket.readyState === Socket.OPEN
    ) {
      socket.close(1000);
    }
  };

  /** Ends the stream; a pending finish resolves with what was shown. */
  const end = (settleShown: boolean) => {
    if (phase === "done") {
      return;
    }
    phase = "done";
    buffered = [];
    clearTimeout(finishTimer);
    if (settleShown) {
      emit(settle(transcript));
    }
    resolveFinish?.();
    resolveFinish = null;
  };

  const requestFinish = () => {
    // An empty text frame: "no more audio, send me the rest".
    socket.send("");
  };

  socket.onopen = () => {
    if (phase === "done") {
      close();
      return;
    }
    socket.send(
      JSON.stringify(sonioxConfig(options.model, options.languageHints)),
    );
    for (const chunk of buffered) {
      socket.send(chunk);
    }
    buffered = [];
    bufferedBytes = 0;
    if (finishRequested) {
      phase = "finishing";
      requestFinish();
    } else {
      phase = "open";
    }
  };

  // An error frame: the provider ends the stream. During a flush, what was
  // shown is kept and the flush just ends.
  const fail = (response: SonioxResponse) => {
    const finishing = phase === "finishing";
    end(finishing);
    close();
    if (!finishing) {
      events.onError(
        new DictationStreamError(
          response.error_type ?? "error",
          response.error_message ?? "The transcription service stopped.",
        ),
      );
    }
  };

  socket.onmessage = (event: MessageEvent) => {
    if (phase === "done") {
      return;
    }
    const response = parse(event.data);
    if (!response) {
      return;
    }
    if (response.error_code !== undefined || response.error_message) {
      fail(response);
      return;
    }
    if (Array.isArray(response.tokens)) {
      emit(applyTokens(transcript, response.tokens));
    }
    if (response.finished) {
      end(true);
      close();
    }
  };

  socket.onclose = () => {
    if (phase === "done") {
      return;
    }
    const finishing = phase === "finishing" || finishRequested;
    end(finishing);
    if (!finishing) {
      events.onError(
        new DictationStreamError(
          "connection-lost",
          "The connection to the transcription service was lost.",
        ),
      );
    }
  };

  return {
    sendAudio(chunk) {
      if (phase === "open") {
        socket.send(chunk);
      } else if (phase === "connecting" && !finishRequested) {
        if (bufferedBytes + chunk.byteLength <= MAX_BUFFERED_BYTES) {
          buffered.push(chunk);
          bufferedBytes += chunk.byteLength;
        }
      }
    },
    finish() {
      if (finishPromise) {
        return finishPromise;
      }
      if (phase === "done") {
        finishPromise = Promise.resolve();
        return finishPromise;
      }
      finishPromise = new Promise<void>((resolve) => {
        resolveFinish = resolve;
      });
      finishTimer = setTimeout(() => {
        end(true);
        close();
      }, options.finishTimeoutMs ?? FINISH_TIMEOUT_MS);
      if (phase === "open") {
        phase = "finishing";
        requestFinish();
      } else {
        finishRequested = true;
      }
      return finishPromise;
    },
    cancel() {
      end(false);
      close();
    },
  };
}
