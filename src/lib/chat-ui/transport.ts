import { WorkflowChatTransport } from "@ai-sdk/workflow/client";
import { isToolUIPart } from "ai";
import type { ChatRequestBody } from "@/lib/ai/chat/request";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import { ASK_USER_TOOL } from "@/lib/ai/tools/schemas";

/*
 * The durable chat's transport. Every answer is a server-side run that
 * outlives this tab, so the client only ever (re)attaches to it:
 *
 * - `POST /api/chat` starts a turn and streams it; the run id comes back in
 *   `x-workflow-run-id` and is kept for reconnecting.
 * - When that stream is cut (network, reload, a crashed server), the
 *   transport reconnects to the run's own stream URL, from the chunk it had.
 * - The transport gives up on the first failed fetch, but a crashed server
 *   takes ~50 s to resume a run, so GETs here retry network errors and 5xx
 *   with backoff for two minutes, reporting each attempt (the composer shows
 *   "Reconnecting · attempt 3"). A browser that comes back online retries
 *   at once.
 * - A `POST /api/chat` that never got an answer (the fetch itself failed;
 *   never an HTTP status) is sent twice more, at least 1.5 s apart. The
 *   message keeps its id, so a first POST that did land is not a second
 *   turn: the server answers with that turn's stream (or, once it ended,
 *   `duplicate-message`, and the chat loads the server's copy).
 */

interface ConnectionReporter {
  retrying(attempt: number, offline: boolean): void;
  recovered(): void;
}

export interface TransportBindings {
  /** The model and effort to send with the next turn. */
  selection(): { model: ModelId; effort: Effort };
  /** The run to reconnect to (null: the chat's active run). */
  runId(): string | null;
  /** The stored message a new user message replaces (an edit), if any. */
  editOf(messageId: string): string | undefined;
  /** A user message is on its way to the server. */
  sending(messageId: string): void;
  setRunId(runId: string): void;
  /**
   * The run to resume goes on with a message that has parts already (it was
   * approved, say): its stream holds only what came after them.
   */
  continues(): boolean;
  connection: ConnectionReporter;
}

const RETRY_WINDOW_MS = 120_000;
/** Times a chat POST is sent again after a network error. */
const POST_RETRIES = 2;
const POST_RETRY_MIN_MS = 1500;

class RetryableStatus extends Error {}

function backoffMs(attempt: number): number {
  const base = Math.min(1000 * 2 ** (attempt - 1), 8000);
  return base * (0.8 + Math.random() * 0.4);
}

/** `ms`, or less when the browser comes back online (unless `full`). */
function wait(
  ms: number,
  signal: AbortSignal | null | undefined,
  full = false,
) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      signal?.removeEventListener("abort", abort);
      resolve();
    };
    const abort = () => {
      clearTimeout(timer);
      window.removeEventListener("online", done);
      reject(new DOMException("Aborted", "AbortError"));
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    const timer = setTimeout(done, ms);
    if (!full) {
      window.addEventListener("online", done, { once: true });
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function fetchOrRetryable(
  input: Parameters<typeof fetch>[0],
  init: RequestInit | undefined,
  deadline: number,
): Promise<Response> {
  const response = await fetch(input, init);
  if (response.status >= 500 && Date.now() < deadline) {
    throw new RetryableStatus(String(response.status));
  }
  return response;
}

function shouldRetry(init: RequestInit | undefined, deadline: number) {
  return !init?.signal?.aborted && Date.now() < deadline;
}

function pathOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") {
    return new URL(input, window.location.href).pathname;
  }
  return input instanceof URL ? input.pathname : new URL(input.url).pathname;
}

/** A chat POST, sent again only when the request never got an answer. */
async function postWithRetries(
  connection: ConnectionReporter,
  input: Parameters<typeof fetch>[0],
  init: RequestInit | undefined,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(input, init);
      if (attempt > 0) {
        connection.recovered();
      }
      return response;
    } catch (error) {
      if (attempt >= POST_RETRIES || init?.signal?.aborted) {
        throw error;
      }
      connection.retrying(attempt + 1, !navigator.onLine);
      await wait(
        Math.max(POST_RETRY_MIN_MS, backoffMs(attempt + 1)),
        init?.signal,
        true,
      );
    }
  }
}

/** A GET (a reconnect), retried through network errors and 5xx. */
async function getWithRetries(
  connection: ConnectionReporter,
  input: Parameters<typeof fetch>[0],
  init: RequestInit | undefined,
  windowMs: number,
): Promise<Response> {
  const deadline = Date.now() + windowMs;
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetchOrRetryable(input, init, deadline);
      if (attempt > 0) {
        connection.recovered();
      }
      return response;
    } catch (error) {
      if (!shouldRetry(init, deadline)) {
        throw error;
      }
      connection.retrying(attempt + 1, !navigator.onLine);
      await wait(backoffMs(attempt + 1), init?.signal);
    }
  }
}

/**
 * `fetch` that keeps retrying GETs (reconnects) through outages, and sends
 * a chat POST again after a network error.
 */
export function resilientFetch(
  connection: ConnectionReporter,
  windowMs = RETRY_WINDOW_MS,
): typeof fetch {
  return (input, init) => {
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "GET") {
      return getWithRetries(connection, input, init, windowMs);
    }
    if (method === "POST" && pathOf(input) === "/api/chat") {
      return postWithRetries(connection, input, init);
    }
    return fetch(input, init);
  };
}

/**
 * What a message sends. For an assistant message (an approval, answers to
 * questions) only the answers: the server reads nothing else of it, and a
 * long run's whole message is past the request's limits.
 */
export function partsToSend(message: ChatUIMessage): ChatUIMessage["parts"] {
  if (message.role !== "assistant") {
    return message.parts;
  }
  return message.parts.filter(
    (part) =>
      isToolUIPart(part) &&
      (part.state === "approval-responded" ||
        (part.type === `tool-${ASK_USER_TOOL}` &&
          part.state === "output-available")),
  );
}

/** The body of `POST /api/chat` for a send, an edit or a regenerate. */
export function requestBody(
  bindings: Pick<TransportBindings, "selection" | "editOf">,
  {
    id,
    messages,
    trigger,
    messageId,
  }: {
    id: string;
    messages: readonly ChatUIMessage[];
    trigger: ChatRequestBody["trigger"];
    messageId?: string;
  },
): ChatRequestBody {
  const { model, effort } = bindings.selection();
  const body: ChatRequestBody = { id, trigger, model, effort };
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timeZone) {
    body.timeZone = timeZone;
  }
  if (trigger === "regenerate-message" && messageId) {
    body.messageId = messageId;
  }
  const last = messages.at(-1);
  if (trigger !== "submit-message" || !last || last.role === "system") {
    return body;
  }
  body.message = { id: last.id, role: last.role, parts: partsToSend(last) };
  const editOf = last.role === "user" ? bindings.editOf(last.id) : undefined;
  if (editOf) {
    body.editOf = editOf;
  }
  return body;
}

export function createChatTransport(bindings: TransportBindings) {
  const transport = new WorkflowChatTransport<ChatUIMessage>({
    api: "/api/chat",
    fetch: resilientFetch(bindings.connection),
    maxConsecutiveErrors: 5,
    prepareSendMessagesRequest: ({ id, messages, trigger, messageId }) => {
      const last = messages.at(-1);
      if (trigger === "submit-message" && last?.role === "user") {
        bindings.sending(last.id);
      }
      return {
        api: "/api/chat",
        body: requestBody(bindings, { id, messages, trigger, messageId }),
        headers: { "content-type": "application/json" },
      };
    },
    onChatSendMessage: (response) => {
      const runId = response.headers.get("x-workflow-run-id");
      if (runId) {
        bindings.setRunId(runId);
      }
    },
    prepareReconnectToStreamRequest: ({ id }) => {
      const runId = bindings.runId();
      const chat = encodeURIComponent(id);
      return {
        api: runId
          ? `/api/chat/${chat}/runs/${encodeURIComponent(runId)}/stream`
          : `/api/chat/${chat}/stream`,
      };
    },
  });
  // A replay from the run's first chunk is the whole message, so the SDK
  // empties it first; not when an earlier run wrote its beginning.
  return Object.defineProperty(transport, "resumeStreamIsReplay", {
    get: () => !bindings.continues(),
  });
}
