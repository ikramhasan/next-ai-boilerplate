import "server-only";
import { env } from "@/env";

/**
 * Whether the composer offers speech to text, dictation and recordings
 * (`src/lib/transcription/`) alike: a Soniox key is configured, or the
 * app runs on mocks (`AI_MOCK=true`, which always uses the scripted
 * transcript, key or not). Decided on the server per request and rendered
 * from there; without it there is no microphone button at all, and audio
 * and video files are refused like any unknown type.
 */
export function isDictationEnabled(): boolean {
  return env.AI_MOCK || env.SONIOX_API_KEY !== undefined;
}
