/*
 * A live transcript as the provider streams it, and the small interface
 * both stream clients (`soniox-stream.ts`, `mock-stream.ts`) implement.
 * Client-safe and pure, apart from the error class.
 *
 * Final tokens arrive once and never change: they are appended. Non-final
 * tokens are provisional and every response carries the whole current set:
 * they are rebuilt each time. Token text carries its own spacing. Endpoint
 * detection and manual finalisation add marker tokens (`<end>`, `<fin>`)
 * that are never shown.
 */

export interface TranscriptToken {
  text: string;
  is_final: boolean;
  language?: string;
}

export interface Transcript {
  /** Settled text, appended to as final tokens arrive. */
  final: string;
  /** Provisional words after it, replaced by every response. */
  interim: string;
}

export const EMPTY_TRANSCRIPT: Transcript = { final: "", interim: "" };

const MARKERS = new Set(["<end>", "<fin>"]);

export function isMarkerToken(text: string): boolean {
  return MARKERS.has(text.trim());
}

/** The transcript after one response's tokens. */
export function applyTokens(
  transcript: Transcript,
  tokens: readonly TranscriptToken[],
): Transcript {
  let final = transcript.final;
  let interim = "";
  for (const token of tokens) {
    if (typeof token.text !== "string" || isMarkerToken(token.text)) {
      continue;
    }
    if (token.is_final) {
      final += token.text;
    } else {
      interim += token.text;
    }
  }
  return { final, interim };
}

/** Whatever was showing, all of it settled (a flush that never confirmed). */
export function settle(transcript: Transcript): Transcript {
  return { final: transcript.final + transcript.interim, interim: "" };
}

export interface TranscriptStreamEvents {
  /** The transcript changed (every response that adds or revises words). */
  onTranscript: (transcript: Transcript) => void;
  /** The stream broke while listening; what was final so far stays final. */
  onError: (error: DictationStreamError) => void;
}

export interface TranscriptStream {
  /** 16 kHz mono PCM16; buffered until the connection is open. */
  sendAudio: (chunk: ArrayBuffer) => void;
  /**
   * Ask for the last words and wait for them (with a timeout). Resolves
   * once the transcript is complete; anything still provisional by then is
   * settled as final, since the user saw it.
   */
  finish: () => Promise<void>;
  /** Drop it: no more events. */
  cancel: () => void;
}

/** Why a stream ended early, in the provider's terms (`error_type`). */
export class DictationStreamError extends Error {
  readonly type: string;
  constructor(type: string, message: string) {
    super(message);
    this.name = "DictationStreamError";
    this.type = type;
  }
}
