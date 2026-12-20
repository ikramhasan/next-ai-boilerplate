import { WorkflowChatTransport } from "@ai-sdk/workflow/client";
import type { ChatRequestBody } from "@/lib/ai/chat/request";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";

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
  setRunId(runId: string): void;
  connection: ConnectionReporter;
}

const RETRY_WINDOW_MS = 120_000;

class RetryableStatus extends Error {}

function backoffMs(attempt: number): number {
  const base = Math.min(1000 * 2 ** (attempt - 1), 8000);
  return base * (0.8 + Math.random() * 0.4);
}

function wait(ms: number, signal: AbortSignal | null | undefined) {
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
    const timer = setTimeout(done, ms);
    window.addEventListener("online", done, { once: true });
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

/** `fetch` that keeps retrying GETs (reconnects) through outages. */
export function resilientFetch(
  connection: ConnectionReporter,
  windowMs = RETRY_WINDOW_MS,
): typeof fetch {
  return async (input, init) => {
    if ((init?.method ?? "GET").toUpperCase() !== "GET") {
      return fetch(input, init);
    }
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
  };
}

/** The body of `POST /api/chat` for a send, a regenerate or an edit. */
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
  body.message = { id: last.id, role: last.role, parts: last.parts };
  const editOf = last.role === "user" ? bindings.editOf(last.id) : undefined;
  if (editOf) {
    body.editOf = editOf;
  }
  return body;
}

export function createChatTransport(bindings: TransportBindings) {
  return new WorkflowChatTransport<ChatUIMessage>({
    api: "/api/chat",
    fetch: resilientFetch(bindings.connection),
    maxConsecutiveErrors: 5,
    prepareSendMessagesRequest: ({ id, messages, trigger, messageId }) => ({
      api: "/api/chat",
      body: requestBody(bindings, { id, messages, trigger, messageId }),
      headers: { "content-type": "application/json" },
    }),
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
}
