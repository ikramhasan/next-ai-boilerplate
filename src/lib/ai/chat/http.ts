import "server-only";
import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { createUIMessageStreamResponse } from "ai";
import type { run } from "@/db/schema/chat";
import { MESSAGES } from "@/i18n/messages";
import type { UsageSums } from "./metadata";
import { type StreamDecoration, toUIChunkStream } from "./stream";
import type { ChatErrorKind, ChatRefusalReason } from "./types";
import { redactChunks, type UsageViewer } from "./usage-visibility";

/*
 * HTTP pieces shared by the chat routes.
 */

/** Machine-readable reasons a chat request was refused. */
export type ChatErrorCode =
  | "invalid-request"
  | "too-large"
  | "not-found"
  | "run-active"
  | "duplicate-message"
  | "attachment-unavailable"
  | "attachments-too-large"
  | "rate-limited"
  | "spend-limit"
  | "out-of-credits"
  | "concurrency-limit"
  | "chat-paused"
  | "account-suspended"
  | "server-error";

const KIND: Record<ChatErrorCode, ChatErrorKind> = {
  "invalid-request": "generic",
  "too-large": "generic",
  "not-found": "generic",
  "run-active": "generic",
  "duplicate-message": "generic",
  "attachment-unavailable": "generic",
  "attachments-too-large": "context-length",
  "rate-limited": "rate-limited",
  "spend-limit": "spend-limit",
  "out-of-credits": "out-of-credits",
  "concurrency-limit": "rate-limited",
  "chat-paused": "paused",
  "account-suspended": "generic",
  "server-error": "generic",
};

const STATUS: Record<ChatErrorCode, number> = {
  "invalid-request": 400,
  "too-large": 413,
  "not-found": 404,
  "run-active": 409,
  "duplicate-message": 409,
  "attachment-unavailable": 400,
  "attachments-too-large": 413,
  "rate-limited": 429,
  "spend-limit": 429,
  "out-of-credits": 402,
  "concurrency-limit": 429,
  "chat-paused": 503,
  "account-suspended": 403,
  "server-error": 500,
};

const REFUSALS = MESSAGES.en.chat.refusals;

/** Whether `value` names a refusal sentence (`chat.refusals.<reason>`). */
export function isRefusalReason(value: unknown): value is ChatRefusalReason {
  return typeof value === "string" && Object.hasOwn(REFUSALS, value);
}

/**
 * `{ error: { code, kind, reason, message, retryAfter? } }` with the code's
 * status. `kind` is the `ChatError` preset to show; `reason` names the
 * sentence the client shows in the viewer's language
 * (`chat.refusals.<reason>`). `message` is that sentence in English (or a
 * more technical `detail`), for API clients only.
 */
export function chatErrorResponse(
  code: ChatErrorCode,
  reason: ChatRefusalReason,
  retryAfter?: number,
  detail?: string,
): Response {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (retryAfter !== undefined) {
    headers["Retry-After"] = String(retryAfter);
  }
  return Response.json(
    {
      error: {
        code,
        kind: KIND[code],
        reason,
        message: detail ?? REFUSALS[reason],
        ...(retryAfter === undefined ? {} : { retryAfter }),
      },
    },
    { status: STATUS[code], headers },
  );
}

export class BodyTooLargeError extends Error {}

/** The request body as JSON, refusing more than `maxBytes`. */
export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError();
  }
  if (!request.body) {
    throw new SyntaxError("Empty body.");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

type RunRow = typeof run.$inferSelect;

/** The decoration of a run's stream, from its row (see `stream.ts`). */
export function decorationOf(row: RunRow): StreamDecoration {
  return {
    runId: row.id,
    messageId: row.assistantMessageId,
    requestedModel: row.requestedModelId,
    effort: row.effort,
    base: (row.messageUsageBase as UsageSums | null) ?? null,
  };
}

/**
 * A run's durable stream (read from index 0) as a UI message stream, as
 * `viewer` may see it (usage only for admins, `usage-visibility.ts`).
 */
export function runStreamResponse(
  raw: ReadableStream<ModelCallStreamPart>,
  decoration: StreamDecoration,
  {
    chatId,
    startIndex = 0,
    viewer,
  }: { chatId: string; startIndex?: number; viewer: UsageViewer },
): Response {
  return createUIMessageStreamResponse({
    stream: toUIChunkStream(raw, decoration, startIndex).pipeThrough(
      redactChunks(viewer),
    ),
    headers: {
      "x-workflow-run-id": decoration.runId,
      "x-chat-id": chatId,
      "x-message-id": decoration.messageId,
      "Cache-Control": "no-store",
    },
  });
}
