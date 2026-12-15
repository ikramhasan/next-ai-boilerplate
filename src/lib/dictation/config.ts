import "server-only";
import { env } from "@/env";

/**
 * Whether the composer offers dictation: a Soniox key is configured, or the
 * app runs on mocks (`AI_MOCK=true`, which always uses the scripted
 * transcript, key or not). Decided on the server per request and rendered
 * from there; without it there is no microphone button at all.
 */
export function isDictationEnabled(): boolean {
  return env.AI_MOCK || env.SONIOX_API_KEY !== undefined;
}
