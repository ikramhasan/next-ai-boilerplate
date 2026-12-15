import { languageHints } from "./languages";
import { openMockStream } from "./mock-stream";
import {
  DICTATION_SESSIONS_PATH,
  type DictationError,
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

/** The server would not start a session; `message` is for the user. */
export class DictationRefusedError extends Error {
  readonly code: DictationError["error"];
  readonly retryAfter?: number;
  constructor(body: DictationError) {
    super(body.message);
    this.name = "DictationRefusedError";
    this.code = body.error;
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

const UNAVAILABLE: DictationError = {
  error: "unavailable",
  message: "Dictation couldn't start. Check your connection and try again.",
};

async function open(): Promise<DictationSession> {
  let response: Response;
  try {
    response = await fetch(DICTATION_SESSIONS_PATH, {
      method: "POST",
      cache: "no-store",
    });
  } catch {
    throw new DictationRefusedError(UNAVAILABLE);
  }
  const body: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const session = dictationSessionSchema.safeParse(body);
    if (session.success) {
      return session.data;
    }
    throw new DictationRefusedError(UNAVAILABLE);
  }
  const refusal = dictationErrorSchema.safeParse(body);
  throw new DictationRefusedError(refusal.success ? refusal.data : UNAVAILABLE);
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
      languageHints: languageHints(navigator.languages ?? [navigator.language]),
    },
    events,
  );
}

export const dictationClient: DictationClient = { open, close, connect };
