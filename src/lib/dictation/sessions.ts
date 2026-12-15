import "server-only";
import { z } from "zod";
import { env } from "@/env";
import { CHAT_PAUSED_MESSAGE, readAppSettings } from "@/lib/admin/enforcement";
import { spendLimitRefusal } from "@/lib/ai/chat/spend-limit";
import {
  DICTATION_MAX_SESSION_SECONDS,
  DICTATION_MODEL,
  DICTATION_START_RATE_LIMIT,
} from "@/lib/ai/limits";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import type { SessionUser } from "@/lib/auth/session";
import { getCreditBalance } from "@/lib/credits/balance";
import { isDictationEnabled } from "./config";
import type { DictationError, DictationSession } from "./protocol";
import {
  abandonDictationSession,
  endDictationSession,
  openDictationSession,
} from "./session-store";
import { sonioxRealtimeOrigin } from "./soniox-hosts";
import { mintSonioxKey } from "./soniox-key";

/*
 * The dictation routes' logic (`src/app/api/dictation/sessions/`). The
 * server opens a session (checks, a metered `model_call` row, a temporary
 * Soniox key) and closes it (settles the charge); the audio and the
 * transcript never come here.
 */

const STATUS: Record<DictationError["error"], number> = {
  "out-of-credits": 402,
  "rate-limit": 429,
  "spend-limit": 429,
  paused: 503,
  unavailable: 503,
};

const NO_STORE = { "Cache-Control": "no-store" } as const;

function refuse(
  error: DictationError["error"],
  message: string,
  retryAfter?: number,
): Response {
  const body: DictationError = {
    error,
    message,
    ...(retryAfter === undefined ? {} : { retryAfter }),
  };
  return Response.json(body, {
    status: STATUS[error],
    headers:
      retryAfter === undefined
        ? NO_STORE
        : { ...NO_STORE, "Retry-After": String(retryAfter) },
  });
}

const UNAVAILABLE_MESSAGE = "Dictation isn't available right now.";

/**
 * Why the user may not start a session now, as the response to send, or
 * null. In order: the feature, the admin's pause, the start rate, credits
 * (admins are metered, never blocked: `SessionUser.isAdmin`, decided by
 * `session.ts`), and the daily spend caps.
 */
async function refusal(user: SessionUser): Promise<Response | null> {
  if (!isDictationEnabled()) {
    return refuse("unavailable", UNAVAILABLE_MESSAGE);
  }
  // Admins are paused too: the switch stops all new provider spend.
  if (!(await readAppSettings()).chatEnabled) {
    return refuse("paused", CHAT_PAUSED_MESSAGE);
  }
  const limit = await consumeRateLimit(
    `dictation:start:${user.id}`,
    DICTATION_START_RATE_LIMIT,
  );
  if (!limit.allowed) {
    return refuse(
      "rate-limit",
      "You are starting dictation too often. Wait a moment and try again.",
      limit.retryAfter,
    );
  }
  // Also issues the sign-up grant on an account's first use.
  if (!user.isAdmin && (await getCreditBalance(user.id)).remainingMicros <= 0) {
    return refuse(
      "out-of-credits",
      "You've used all of your plan's credits, so dictation can't start.",
    );
  }
  const spendLimited = await spendLimitRefusal(user.id);
  if (spendLimited) {
    return refuse("spend-limit", spendLimited);
  }
  return null;
}

/** `POST /api/dictation/sessions`: 201 with a `DictationSession`. */
export async function startDictationSession(
  user: SessionUser,
): Promise<Response> {
  const refused = await refusal(user);
  if (refused) {
    return refused;
  }
  const id = await openDictationSession(user.id);
  let session: DictationSession;
  if (env.AI_MOCK) {
    // A scripted transcript in the browser; metered all the same.
    session = { id, mode: "mock", maxSeconds: DICTATION_MAX_SESSION_SECONDS };
  } else {
    const apiKey = await mintSonioxKey(id);
    if (!apiKey) {
      await abandonDictationSession(user.id, id);
      return refuse("unavailable", UNAVAILABLE_MESSAGE);
    }
    session = {
      id,
      mode: "soniox",
      maxSeconds: DICTATION_MAX_SESSION_SECONDS,
      url: `${sonioxRealtimeOrigin(env.SONIOX_REGION)}/transcribe-websocket`,
      apiKey,
      model: DICTATION_MODEL,
    };
  }
  return Response.json(session, { status: 201, headers: NO_STORE });
}

const sessionIdSchema = z.uuid();

/**
 * `POST /api/dictation/sessions/<id>/end`: 204, charged for the time the
 * server measured. The request has no body; a duration from the client is
 * never read. Someone else's session and an unknown id are the same 404.
 */
export async function endDictation(
  user: SessionUser,
  rawId: string,
): Promise<Response> {
  const id = sessionIdSchema.safeParse(rawId);
  const ended = id.success && (await endDictationSession(user.id, id.data));
  if (!ended) {
    return Response.json(
      { error: "not-found" },
      { status: 404, headers: NO_STORE },
    );
  }
  return new Response(null, { status: 204, headers: NO_STORE });
}
