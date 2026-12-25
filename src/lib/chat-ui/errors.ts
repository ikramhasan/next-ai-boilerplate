import type { useTranslations } from "next-intl";
import type { Messages } from "@/i18n/messages";
import type { ChatErrorKind, ChatRefusalReason } from "@/lib/ai/chat/types";

/*
 * Turns what `useChat` reports as an error into something the `ChatError`
 * block can show. A refused `POST /api/chat` reaches the client as an Error
 * whose message is `Failed to fetch chat: <status> <body>` (the transport's
 * wording), with the body `{ error: { code, kind, reason, message,
 * retryAfter? } }`. Errors during a turn never come this way: they arrive as
 * message metadata.
 *
 * The text is never the server's: a refusal says `chat.refusals.<reason>`,
 * a turn's failure `chat.errors.<kind>`, in the viewer's language
 * (`chatErrorText`). Stored messages and the API stay language-independent.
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

export interface RequestErrorInfo {
  kind: ChatErrorKind;
  /**
   * The refusal's sentence, `chat.refusals.<reason>`: the server's, or the
   * client's own when the server's answer was not ours. Unchecked: a name
   * this client does not know falls back to the kind's sentence.
   */
  reason?: string;
  /** The server's refusal code (`run-active`, `rate-limited`, …). */
  code?: string;
  status?: number;
  /** Seconds until a retry makes sense (rate limits). */
  retryAfter?: number;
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
    reason?: unknown;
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
  if (
    !info ||
    (typeof info.message !== "string" && typeof info.reason !== "string")
  ) {
    return null;
  }
  const result: RequestErrorInfo = {
    kind: isKind(info.kind) ? info.kind : "generic",
    status,
  };
  if (typeof info.reason === "string") {
    result.reason = info.reason;
  }
  if (typeof info.code === "string") {
    result.code = info.code;
  }
  if (typeof info.retryAfter === "number" && info.retryAfter > 0) {
    result.retryAfter = info.retryAfter;
  }
  return result;
}

/** A refused chat request, from its status and body. */
export function parseRefusal(status: number, body: string): RequestErrorInfo {
  const parsed = fromBody(status, body);
  if (parsed) {
    return parsed;
  }
  return status >= 500
    ? { kind: "overloaded", reason: "serverProblem", status }
    : { kind: "generic", reason: "requestRefused", status };
}

export function parseRequestError(error: unknown): RequestErrorInfo {
  const text = error instanceof Error ? error.message : String(error ?? "");
  const match = /Failed to fetch chat: (\d{3}) ([\s\S]*)$/.exec(text);
  if (match) {
    return parseRefusal(Number(match[1]), match[2] ?? "");
  }
  if (NETWORK.test(text) || error instanceof TypeError) {
    return { kind: "network", reason: "connectionLost" };
  }
  return { kind: "generic", reason: "generic" };
}

/** A translator for the `chat` namespace (`useTranslations("chat")`). */
type ChatTranslator = ReturnType<typeof useTranslations<"chat">>;

const KIND_KEYS: Record<ChatErrorKind, keyof Messages["chat"]["errors"]> = {
  "rate-limited": "rateLimited",
  overloaded: "overloaded",
  refused: "refused",
  "context-length": "contextLength",
  network: "network",
  "spend-limit": "spendLimit",
  "out-of-credits": "outOfCredits",
  paused: "paused",
  generic: "generic",
};

/**
 * The sentence for a failure: its refusal reason's when it has a known one,
 * else its kind's. Never the server's English `message`.
 */
export function chatErrorText(
  t: ChatTranslator,
  error: { kind: ChatErrorKind; reason?: string },
): string {
  if (error.reason && t.has(`refusals.${error.reason as ChatRefusalReason}`)) {
    return t(`refusals.${error.reason as ChatRefusalReason}`);
  }
  return t(`errors.${KIND_KEYS[error.kind] ?? "generic"}`);
}
