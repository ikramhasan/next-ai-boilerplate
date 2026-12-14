import "server-only";
import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import { and, eq } from "drizzle-orm";
import { getRun, resumeHook } from "workflow/api";
import { db } from "@/db/client";
import { run } from "@/db/schema/chat";
import type { SessionUser } from "@/lib/auth/session";
import { findOwnedChat } from "./chat-store";
import { type ChatControl, chatHookToken } from "./control";
import { chatErrorResponse, decorationOf, runStreamResponse } from "./http";

/*
 * Reconnect and stop. Both are keyed by chat id; the run is always resolved
 * on the server from rows the caller owns, so a run id from the client is
 * at most a pointer to check, never authority.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function notFound() {
  return chatErrorResponse("not-found", "Chat not found.");
}

function noContent() {
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}

/** `?startIndex=N`: a non-negative integer, default 0. */
function startIndexOf(request: Request): number | null {
  const value = new URL(request.url).searchParams.get("startIndex");
  if (value === null || value === "") {
    return 0;
  }
  const index = Number(value);
  return Number.isSafeInteger(index) && index >= 0 ? index : null;
}

export async function reconnectToChat(
  request: Request,
  user: SessionUser,
  target: { chatId: string; runId?: string },
): Promise<Response> {
  const startIndex = startIndexOf(request);
  if (startIndex === null) {
    return chatErrorResponse(
      "invalid-request",
      "startIndex must be a non-negative integer.",
    );
  }
  if (!UUID.test(target.chatId)) {
    return notFound();
  }
  const owned = await findOwnedChat(user.id, target.chatId.toLowerCase());
  if (!owned) {
    return notFound();
  }
  const runId = target.runId ?? owned.activeRunId;
  if (!runId) {
    return noContent();
  }
  const [row] = await db
    .select()
    .from(run)
    .where(
      and(eq(run.id, runId), eq(run.chatId, owned.id), eq(run.userId, user.id)),
    );
  if (!row) {
    return target.runId ? notFound() : noContent();
  }
  const raw = getRun(row.id).getReadable<ModelCallStreamPart>({
    startIndex: 0,
  });
  return runStreamResponse(raw, decorationOf(row), {
    chatId: owned.id,
    startIndex,
    viewer: { showUsage: user.isAdmin },
  });
}

export async function stopChat(
  user: SessionUser,
  chatId: string,
): Promise<Response> {
  if (!UUID.test(chatId)) {
    return notFound();
  }
  const owned = await findOwnedChat(user.id, chatId.toLowerCase());
  if (!owned) {
    return notFound();
  }
  const runId = owned.activeRunId;
  if (!runId) {
    return Response.json(
      { stopped: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    await resumeHook<ChatControl>(chatHookToken(owned.id), {
      type: "stop",
      runId,
    });
  } catch (error) {
    // The run ended between the read and the stop.
    console.info("[chat] stop found no run", runId, error);
    return Response.json(
      { stopped: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { stopped: true, runId },
    { status: 202, headers: { "Cache-Control": "no-store" } },
  );
}
