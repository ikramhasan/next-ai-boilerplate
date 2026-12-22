import { localOnly, log } from "@/lib/log";
import "server-only";
import { z } from "zod";
import { env } from "@/env";
import { DICTATION_MAX_SESSION_SECONDS } from "@/lib/ai/limits";
import { sonioxApiOrigin } from "./soniox-hosts";

/*
 * Minting Soniox temporary keys
 * (https://docs.soniox.com/api-reference/auth/create_temporary_api_key).
 * The project key never leaves the server; the browser gets a key that
 * opens one WebSocket, within a minute, for at most the session cap.
 *
 * Nothing that identifies the user or this app goes to Soniox: the client
 * reference is the session's own id.
 */

/** How long the browser has to open the WebSocket with the key. */
const KEY_EXPIRES_IN_SECONDS = 60;

/** How long the mint may take before the session is given up. */
const MINT_TIMEOUT_MS = 10_000;

const mintResponseSchema = z.object({
  api_key: z.string().min(1),
  expires_at: z.string(),
});

/**
 * A single-use temporary key for the session `sessionId`, or null when
 * there is no project key or Soniox refused (logged here, with Soniox's
 * status and body; never the key).
 */
export async function mintSonioxKey(sessionId: string): Promise<string | null> {
  const projectKey = env.SONIOX_API_KEY;
  if (!projectKey) {
    return null;
  }
  const url = `${sonioxApiOrigin(env.SONIOX_REGION)}/v1/auth/temporary-api-key`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${projectKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        usage_type: "transcribe_websocket",
        expires_in_seconds: KEY_EXPIRES_IN_SECONDS,
        single_use: true,
        max_session_duration_seconds: DICTATION_MAX_SESSION_SECONDS,
        client_reference_id: sessionId,
      }),
      signal: AbortSignal.timeout(MINT_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    log.error(
      "[dictation] could not reach Soniox to mint a key",
      localOnly(error instanceof Error ? error.message : String(error)),
    );
    return null;
  }
  if (response.status !== 201 && response.status !== 200) {
    const body = await response.text().catch(() => "");
    log.error(
      `[dictation] Soniox refused a temporary key: ${response.status}`,
      localOnly(body.slice(0, 500)),
    );
    return null;
  }
  const parsed = mintResponseSchema.safeParse(
    await response.json().catch(() => null),
  );
  if (!parsed.success) {
    log.error(
      `[dictation] Soniox answered ${response.status} without a temporary key`,
    );
    return null;
  }
  return parsed.data.api_key;
}
