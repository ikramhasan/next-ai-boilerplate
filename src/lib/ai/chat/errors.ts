import type { ChatErrorInfo, ChatErrorKind } from "./types";

/*
 * Map whatever a failed model call produced to one of the UI's error kinds.
 *
 * Errors arrive in many shapes: an `APICallError` thrown by the provider, a
 * `RetryError` wrapping the last attempt, an Anthropic `error` event from the
 * middle of a stream (`{ type: "overloaded_error", message }`), a network
 * `TypeError`, or any of those after the workflow runtime serialised them
 * into plain objects. So this reads fields structurally and never relies on
 * `instanceof`. Pure; runs in workflow context too.
 *
 * Only `kind`, a fixed user-safe `message` and `retryAfter` reach the
 * browser. The message is English, stored with the turn for API clients;
 * the UI says `chat.errors.<kind>` in the viewer's language instead. `detail` goes to the run row, which admins see: for a provider
 * error it is only the HTTP status, the host and Anthropic's error type,
 * never the provider's message (a validation error can quote the request).
 * The message goes to the server log only (`modelErrorLogLine`).
 */

/** The abort reason the stop button uses. */
export const STOP_REASON = "user-stop";

export interface MappedChatError extends ChatErrorInfo {
  /**
   * What failed, for the run row. Server-side only. A provider error is
   * summarised as `401 authentication_error from host:port`.
   */
  detail: string;
}

const MESSAGES: Record<ChatErrorKind, string> = {
  "rate-limited": "Claude is receiving too many requests right now.",
  overloaded: "Claude is overloaded at the moment. Try again shortly.",
  refused: "Claude declined to answer this request.",
  "context-length":
    "This conversation is too long for the model. Start a new chat or remove attachments.",
  network: "The connection to Claude was lost before the answer finished.",
  "spend-limit": "Chat isn't available right now. Try again later.",
  "out-of-credits":
    "Your credits ran out, so this answer stopped here. What it wrote so far is kept.",
  paused: "Chat is paused right now. Try again later.",
  generic: "Something went wrong while answering. Try again.",
};

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null;
}

/** The error and the errors it wraps, outermost first. */
function chain(error: unknown): unknown[] {
  const seen = new Set<unknown>();
  const out: unknown[] = [];
  const queue: unknown[] = [error];
  while (queue.length > 0 && out.length < 12) {
    const current = queue.shift();
    if (current === undefined || current === null || seen.has(current)) {
      continue;
    }
    seen.add(current);
    out.push(current);
    if (isRecord(current)) {
      const errors = current.errors;
      queue.push(
        current.lastError,
        current.cause,
        current.error,
        Array.isArray(errors) ? errors.at(-1) : undefined,
      );
    }
  }
  return out;
}

function text(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (isRecord(value)) {
    const message = typeof value.message === "string" ? value.message : "";
    const name = typeof value.name === "string" ? value.name : "";
    const type = typeof value.type === "string" ? value.type : "";
    return [name, type, message].filter(Boolean).join(": ");
  }
  return "";
}

function statusOf(value: unknown): number | undefined {
  if (!isRecord(value)) {
    return;
  }
  const status = value.statusCode ?? value.status;
  return typeof status === "number" ? status : undefined;
}

/** Anthropic's error type: `rate_limit_error`, `overloaded_error`, ... */
function anthropicTypeOf(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return;
  }
  if (typeof value.type === "string" && value.type.endsWith("_error")) {
    return value.type;
  }
  const data = value.data;
  if (isRecord(data) && isRecord(data.error)) {
    const type = data.error.type;
    if (typeof type === "string") {
      return type;
    }
  }
  if (typeof value.responseBody === "string") {
    const match = /"type"\s*:\s*"([a-z_]+_error)"/.exec(value.responseBody);
    if (match?.[1]) {
      return match[1];
    }
  }
  return;
}

/** What a provider error says about itself (`APICallError`, stream errors). */
interface ProviderError {
  status: number | undefined;
  /** `host[:port]` of the request URL; never its path or query. */
  host: string | undefined;
  /** Anthropic's error type, e.g. `authentication_error`. */
  type: string | undefined;
  /** A system error code when no response came (`ECONNREFUSED`, ...). */
  code: string | undefined;
  /** The provider's own message. Server log only. */
  message: string;
}

function hostOf(url: unknown): string | undefined {
  if (typeof url !== "string") {
    return;
  }
  try {
    return new URL(url).host || undefined;
  } catch {
    return;
  }
}

function oneLine(value: string, max: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}

/** The provider's message: Anthropic's `error.message`, else what came back. */
function providerMessageOf(value: Fields): string {
  const data = value.data;
  if (isRecord(data) && isRecord(data.error)) {
    if (typeof data.error.message === "string") {
      return data.error.message;
    }
  }
  const message = typeof value.message === "string" ? value.message : "";
  // A body that is not Anthropic's error shape (a proxy's, say) leaves only
  // the status text as the message; the body says more.
  const body =
    typeof value.responseBody === "string" && !isRecord(data)
      ? value.responseBody.trim()
      : "";
  return [message, body].filter(Boolean).join(" ");
}

/**
 * The first provider error in `error`'s chain: one with an HTTP status or a
 * request URL (`APICallError`), or an Anthropic error type (a stream's
 * `error` event).
 */
function providerErrorOf(errors: unknown[]): ProviderError | null {
  for (const candidate of errors) {
    if (!isRecord(candidate)) {
      continue;
    }
    const status = statusOf(candidate);
    const host = hostOf(candidate.url);
    const type = anthropicTypeOf(candidate);
    if (status === undefined && host === undefined && type === undefined) {
      continue;
    }
    return {
      status,
      host,
      type,
      code: errors
        .map((error) => (isRecord(error) ? error.code : undefined))
        .find((code): code is string => typeof code === "string"),
      message: providerMessageOf(candidate),
    };
  }
  return null;
}

/**
 * `401 authentication_error from host:port`, or `ECONNREFUSED from
 * host:port` when no response came: no provider text.
 */
function providerSummary(provider: ProviderError): string {
  const what =
    [provider.status, provider.type].filter(Boolean).join(" ") ||
    provider.code ||
    "no response";
  return provider.host ? `${what} from ${provider.host}` : what;
}

function headerOf(value: unknown, name: string): string | undefined {
  if (!(isRecord(value) && isRecord(value.responseHeaders))) {
    return;
  }
  for (const [key, header] of Object.entries(value.responseHeaders)) {
    if (key.toLowerCase() === name && typeof header === "string") {
      return header;
    }
  }
  return;
}

/** Seconds from `retry-after-ms`, `retry-after` (seconds or HTTP date). */
export function parseRetryAfter(
  headers: { retryAfter?: string; retryAfterMs?: string },
  now = Date.now(),
): number | undefined {
  if (headers.retryAfterMs) {
    const ms = Number(headers.retryAfterMs);
    if (Number.isFinite(ms) && ms >= 0) {
      return Math.max(1, Math.ceil(ms / 1000));
    }
  }
  if (headers.retryAfter) {
    const seconds = Number(headers.retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.max(1, Math.ceil(seconds));
    }
    const date = Date.parse(headers.retryAfter);
    if (Number.isFinite(date)) {
      return Math.max(1, Math.ceil((date - now) / 1000));
    }
  }
  return;
}

const RATE = /rate[ _-]?limit|too many requests/i;
const OVERLOADED = /overloaded/i;
const CONTEXT_LENGTH =
  /prompt is too long|context (length|window)|too many (input )?tokens|maximum context|exceeds? the (model'?s )?(context|maximum)/i;
const SPEND =
  /credit balance|billing|spend(ing)? limit|usage limit|payment|quota exceeded/i;
const NETWORK =
  /fetch failed|cannot connect to api|network|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|ENOTFOUND|EAI_AGAIN|socket hang up|terminated|other side closed|TimeoutError|timed out/i;

function classify(
  types: string[],
  statuses: number[],
  all: string,
): ChatErrorKind {
  const has = (type: string) => types.includes(type);
  if (has("rate_limit_error") || statuses.includes(429) || RATE.test(all)) {
    return "rate-limited";
  }
  if (
    has("overloaded_error") ||
    statuses.includes(529) ||
    statuses.includes(503) ||
    OVERLOADED.test(all)
  ) {
    return "overloaded";
  }
  if (has("billing_error") || statuses.includes(402) || SPEND.test(all)) {
    return "spend-limit";
  }
  if (CONTEXT_LENGTH.test(all)) {
    return "context-length";
  }
  if (statuses.length === 0 && NETWORK.test(all)) {
    return "network";
  }
  if (has("api_error") || statuses.some((status) => status >= 500)) {
    return "overloaded";
  }
  return "generic";
}

export function mapChatError(error: unknown): MappedChatError {
  const errors = chain(error);
  for (const candidate of errors) {
    const portable = decodePortable(text(candidate));
    if (portable) {
      return portable;
    }
  }
  const types = errors
    .map(anthropicTypeOf)
    .filter((type): type is string => type !== undefined);
  const statuses = errors
    .map(statusOf)
    .filter((status): status is number => status !== undefined);
  const all = errors.map(text).join(" | ");
  const kind = classify(types, statuses, all);
  const provider = providerErrorOf(errors);
  const result: MappedChatError = {
    kind,
    message: MESSAGES[kind],
    detail: provider
      ? providerSummary(provider)
      : all.slice(0, 2000) || String(error).slice(0, 2000),
  };
  if (kind === "rate-limited" || kind === "overloaded") {
    for (const candidate of errors) {
      const retryAfter = parseRetryAfter({
        retryAfter: headerOf(candidate, "retry-after"),
        retryAfterMs: headerOf(candidate, "retry-after-ms"),
      });
      if (retryAfter !== undefined) {
        result.retryAfter = retryAfter;
        break;
      }
    }
  }
  return result;
}

// --- Portable errors ------------------------------------------------------
//
// Provider errors lose their fields (status, headers, body) when the
// workflow runtime serialises them across a step boundary; only the name
// and message survive. The chat model therefore classifies an error where
// it happens, inside the model step, and rethrows a plain Error whose
// message carries the result: `[chat-error kind=... retry-after=...] detail`.

const PORTABLE =
  /\[chat-error kind=([a-z-]+)(?: retry-after=(\d+))?\] ?([\s\S]*)/;

const KINDS = new Set<string>(Object.keys(MESSAGES));

function decodePortable(message: string): MappedChatError | null {
  const match = PORTABLE.exec(message);
  if (!(match?.[1] && KINDS.has(match[1]))) {
    return null;
  }
  const kind = match[1] as ChatErrorKind;
  const mapped: MappedChatError = {
    kind,
    message: MESSAGES[kind],
    detail: match[3] ?? "",
  };
  if (match[2]) {
    mapped.retryAfter = Number(match[2]);
  }
  return mapped;
}

/**
 * A plain, serialisable Error carrying the classification of `error`.
 * Aborts pass through untouched (they mean "stopped", not "failed").
 */
export function toPortableError(error: unknown): unknown {
  if (isAbortError(error)) {
    return error;
  }
  const mapped = mapChatError(error);
  const portable = new Error(
    portableErrorMessage(mapped.kind, mapped.detail, mapped.retryAfter),
  );
  portable.name = "ChatModelError";
  return portable;
}

/**
 * The message of a portable error: `mapChatError` reads `kind` back from
 * it wherever the error ends up (an app check that fails a model step, e.g.
 * `out-of-credits`, throws an error with this message).
 */
export function portableErrorMessage(
  kind: ChatErrorKind,
  detail: string,
  retryAfter?: number,
): string {
  const retry = retryAfter === undefined ? "" : ` retry-after=${retryAfter}`;
  return `[chat-error kind=${kind}${retry}] ${detail}`;
}

/**
 * The server log's account of a failed model call: the run row's detail
 * plus, for a provider error, the provider's message, e.g.
 * `401 authentication_error from host:8317: invalid x-api-key`. Never the
 * request (headers, key, body). Call it where the error happened, before
 * `toPortableError`: crossing a step boundary drops these fields.
 */
export function modelErrorLogLine(error: unknown): string {
  const mapped = mapChatError(error);
  const provider = providerErrorOf(chain(error));
  const message = provider ? oneLine(provider.message, 500) : "";
  const line = message ? `${mapped.detail}: ${message}` : mapped.detail;
  return `${line} [${mapped.kind}]`;
}

/** The error a refusal (finish reason `content-filter`) is reported as. */
export function refusalError(): MappedChatError {
  return { kind: "refused", message: MESSAGES.refused, detail: "refusal" };
}

/** Strip the server-only detail before anything goes to the browser. */
export function publicError(error: MappedChatError): ChatErrorInfo {
  const info: ChatErrorInfo = { kind: error.kind, message: error.message };
  if (error.retryAfter !== undefined) {
    info.retryAfter = error.retryAfter;
  }
  return info;
}

/** Whether an error is the abort our own stop button caused. */
export function isAbortError(error: unknown): boolean {
  return chain(error).some((candidate) =>
    isRecord(candidate)
      ? candidate.name === "AbortError" || candidate.message === STOP_REASON
      : candidate === STOP_REASON,
  );
}
