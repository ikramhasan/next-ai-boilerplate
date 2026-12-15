import { pcmDurationMs } from "./pcm";
import {
  DictationStreamError,
  EMPTY_TRANSCRIPT,
  settle,
  type Transcript,
  type TranscriptStream,
  type TranscriptStreamEvents,
} from "./transcript";

/*
 * A scripted transcript for `AI_MOCK=true`, the storyboard and tests: no
 * provider, no network. It is clocked by the audio it is sent (each 16 kHz
 * PCM chunk moves it on by its duration), so it only talks while the
 * microphone pipeline really runs, and it arrives like the real thing:
 * provisional words that get revised, then settle; punctuation; a switch
 * from English to Spanish and German mid-message. About 3.5 s of audio.
 */

export interface MockStep {
  /** Audio time (ms) at which this response arrives. */
  at: number;
  /** Text that becomes final (appended). */
  final?: string;
  /** The provisional words after it (replaces the previous set). */
  interim: string;
}

export const MOCK_SCRIPT: readonly MockStep[] = [
  { at: 300, interim: "Can" },
  { at: 500, interim: "Can you graft" },
  { at: 700, interim: "Can you draft a short" },
  { at: 900, final: "Can you draft a short", interim: " note" },
  { at: 1100, interim: " note to the team" },
  { at: 1300, final: " note to the team", interim: " about Friday's" },
  { at: 1500, interim: " about Friday's launch" },
  { at: 1700, final: " about Friday's launch?", interim: "" },
  { at: 2100, interim: " Y luego" },
  { at: 2300, interim: " Y luego tradúcelo" },
  { at: 2500, final: " Y luego tradúcelo al español,", interim: " por" },
  { at: 2800, final: " por favor.", interim: "" },
  { at: 3200, interim: " Danke" },
  { at: 3500, final: " Danke!", interim: "" },
];

export interface MockStreamOptions {
  script?: readonly MockStep[];
  /** Fail as a dropped connection would, at this audio time (stories). */
  failAt?: number;
  /** How long the flush takes (ms). */
  finishDelayMs?: number;
}

export function openMockStream(
  options: MockStreamOptions,
  events: TranscriptStreamEvents,
): TranscriptStream {
  const script = options.script ?? MOCK_SCRIPT;
  let elapsed = 0;
  let next = 0;
  let transcript: Transcript = EMPTY_TRANSCRIPT;
  let done = false;
  let finishing: Promise<void> | null = null;

  const emit = (value: Transcript) => {
    transcript = value;
    events.onTranscript(value);
  };

  /** Every scripted response due by `elapsed`, as one update. */
  const advance = () => {
    let value = transcript;
    const start = next;
    while (next < script.length && (script[next]?.at ?? 0) <= elapsed) {
      const step = script[next];
      next += 1;
      if (step) {
        value = {
          final: value.final + (step.final ?? ""),
          interim: step.interim,
        };
      }
    }
    if (next > start) {
      emit(value);
    }
  };

  return {
    sendAudio(chunk) {
      if (done || finishing) {
        return;
      }
      elapsed += pcmDurationMs(chunk.byteLength);
      if (options.failAt !== undefined && elapsed >= options.failAt) {
        done = true;
        events.onError(
          new DictationStreamError(
            "connection-lost",
            "The connection to the transcription service was lost.",
          ),
        );
        return;
      }
      advance();
    },
    finish() {
      if (finishing) {
        return finishing;
      }
      finishing = new Promise<void>((resolve) => {
        setTimeout(() => {
          if (!done) {
            done = true;
            if (transcript.interim) {
              emit(settle(transcript));
            }
          }
          resolve();
        }, options.finishDelayMs ?? 150);
      });
      return finishing;
    },
    cancel() {
      done = true;
    },
  };
}
