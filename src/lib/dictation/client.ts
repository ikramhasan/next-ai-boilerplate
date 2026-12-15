import { languageHints } from "./languages";
import { openMockStream } from "./mock-stream";
import {
  DICTATION_SESSIONS_PATH,
  type DictationError,
  type DictationRefusalReason,
  type DictationSession,
  dictationErrorSchema,
  dictationSessionEndPath,
  dictationSessionSchema,
} from "./protocol";
import { openSonioxStream } from "./soniox-stream";
import type { TranscriptStream, TranscriptStreamEvents } from "./transcript";

/*
 * The browser's side of a dictation session (client-safe): open it with
 * the server (`POST /api/dictation/sessions`), stream to the provider it
 * names (or the scripted mock), and end it (`…/end`) however it stops. The
 * end is idempotent on the server and sent with `keepalive`, so it still
 * goes out when the page is closing; a session never ended is charged its
 * whole reserve.
 */

// For an answer without a reason this client knows.
const DEFAULT_REASON: Record<DictationError["error"], DictationRefusalReason> =
  {
    "out-of-credits": "outOfCredits",
    "rate-limit": "rateLimited",
    "spend-limit": "userSpendLimit",
    paused: "paused",
    unavailable: "unavailable",
  };

/**
 * The server would not start a session, or could not be reached. `reason`
 * names the sentence to show (`chat.dictation.reasons.<reason>`).
 */
export class DictationRefusedError extends Error {
  readonly code: DictationError["error"];
  readonly reason: DictationRefusalReason | "connectionFailed";
  readonly retryAfter?: number;
  constructor(
    body: DictationError,
    reason: DictationRefusedError["reason"] = body.reason ??
      DEFAULT_REASON[body.error],
  ) {
    super(`Dictation refused: ${body.error}`);
    this.name = "DictationRefusedError";
    this.code = body.error;
    this.reason = reason;
    this.retryAfter = body.retryAfter;
  }
}

export interface DictationClient {
  open: () => Promise<DictationSession>;
  /** Ends the session; resolves once the server has it (or gave up). */
  close: (id: string) => Promise<void>;
  connect: (
    session: DictationSession,
    events: TranscriptStreamEvents,
  ) => TranscriptStream;
}

/** No answer of ours: offline, a proxy's error page, a body we can't read. */
function unreachable() {
  return new DictationRefusedError(
    { error: "unavailable" },
    "connectionFailed",
  );
}

async function open(): Promise<DictationSession> {
  let response: Response;
  try {
    response = await fetch(DICTATION_SESSIONS_PATH, {
      method: "POST",
      cache: "no-store",
    });
  } catch {
    throw unreachable();
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const session = dictationSessionSchema.safeParse(body);
    if (session.success) {
      return session.data;
    }
    throw unreachable();
  }
  const refusal = dictationErrorSchema.safeParse(body);
  throw refusal.success
    ? new DictationRefusedError(refusal.data)
    : unreachable();
}

async function close(id: string): Promise<void> {
  try {
    await fetch(dictationSessionEndPath(id), {
      method: "POST",
      cache: "no-store",
      keepalive: true,
    });
  } catch {
    // Offline or the page is going: the server closes it at its reserve.
  }
}

function connect(
  session: DictationSession,
  events: TranscriptStreamEvents,
): TranscriptStream {
  if (session.mode === "mock") {
    return openMockStream({}, events);
  }
  return openSonioxStream(
    {
      url: session.url,
      apiKey: session.apiKey,
      model: session.model,
      // The language the user reads the app in (`<html lang>`), then the
      // browser's: someone who chose Bengali here likely speaks it.
      languageHints: languageHints([
        document.documentElement.lang,
        ...(navigator.languages ?? [navigator.language]),
      ]),
    },
    events,
  );
}

export const dictationClient: DictationClient = { open, close, connect };
