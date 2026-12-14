import type { ChatErrorInfo, ChatErrorKind } from "@/lib/ai/chat/types";

/*
 * Turns what `useChat` reports as an error into something the `ChatError`
 * block can show. A refused `POST /api/chat` reaches the client as an Error
 * whose message is `Failed to fetch chat: <status> <body>` (the transport's
 * wording), with the body `{ error: { code, kind, message, retryAfter? } }`.
 * Errors during a turn never come this way: they arrive as message
 * metadata.
 */

const KINDS = new Set<ChatErrorKind>([
  "rate-limited",
  "overloaded",
  "refused",
  "context-length",
  "network",
  "spend-limit",
  "out-of-credits",
  "paused",
  "generic",
]);

export interface RequestErrorInfo extends ChatErrorInfo {
  /** The server's refusal code (`run-active`, `rate-limited`, …). */
  code?: string;
  status?: number;
}

const NETWORK =
  /failed to fetch|networkerror|network error|load failed|fetch failed|reconnect/i;

function isKind(value: unknown): value is ChatErrorKind {
  return typeof value === "string" && KINDS.has(value as ChatErrorKind);
}

interface RefusalBody {
  error?: {
    code?: unknown;
    kind?: unknown;
    message?: unknown;
    retryAfter?: unknown;
  };
}

function fromBody(status: number, raw: string): RequestErrorInfo | null {
  let body: RefusalBody;
  try {
    body = JSON.parse(raw) as RefusalBody;
  } catch {
    // Not our JSON (a proxy's error page).
    return null;
  }
  const info = body.error;
  if (!info || typeof info.message !== "string") {
    return null;
  }
  const result: RequestErrorInfo = {
    kind: isKind(info.kind) ? info.kind : "generic",
    message: info.message,
    status,
  };
  if (typeof info.code === "string") {
    result.code = info.code;
  }
  if (typeof info.retryAfter === "number" && info.retryAfter > 0) {
    result.retryAfter = info.retryAfter;
  }
  return result;
}

export function parseRequestError(error: unknown): RequestErrorInfo {
  const text = error instanceof Error ? error.message : String(error ?? "");
  const match = /Failed to fetch chat: (\d{3}) ([\s\S]*)$/.exec(text);
  if (match) {
    const status = Number(match[1]);
    const parsed = fromBody(status, match[2] ?? "");
    if (parsed) {
      return parsed;
    }
    return status >= 500
      ? {
          kind: "overloaded",
          message: "The server had a problem. Try again.",
          status,
        }
      : {
          kind: "generic",
          message: "The request was refused. Try again.",
          status,
        };
  }
  if (NETWORK.test(text) || error instanceof TypeError) {
    return {
      kind: "network",
      message: "The connection was lost. Check your network and try again.",
    };
  }
  return { kind: "generic", message: "Something went wrong. Try again." };
}
