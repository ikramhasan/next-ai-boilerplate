import { z } from "zod";
import { getRequestLocale } from "@/i18n/server";
import { branchChat } from "@/lib/ai/chat/branch-chat";
import { BodyTooLargeError, readJsonBody } from "@/lib/ai/chat/http";
import { CHAT_BRANCH_RATE_LIMIT } from "@/lib/ai/limits";
import { trackFeature } from "@/lib/analytics/server";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";
import { loadChatBody } from "@/lib/sync/server/body";

/*
 * Branch off one of the user's chats at an answer (`{ messageId }`): a new
 * chat with a copy of the conversation up to it. Answers the new chat as a
 * replica keeps it (`ChatBody`), so the browser opens it at once. Starts no
 * run and charges nothing. Someone else's chat is a 404 like a missing one.
 */

const requestSchema = z.object({ messageId: z.uuid() });
const MAX_BODY_BYTES = 1024;

function errorResponse(error: string, status: number, retryAfter?: number) {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}),
      },
    },
  );
}

async function readMessageId(request: Request): Promise<string | null> {
  try {
    const parsed = requestSchema.safeParse(
      await readJsonBody(request, MAX_BODY_BYTES),
    );
    return parsed.success ? parsed.data.messageId : null;
  } catch (error) {
    if (error instanceof BodyTooLargeError || error instanceof SyntaxError) {
      return null;
    }
    throw error;
  }
}

export const POST = withUser<RouteContext<"/api/chats/[chatId]/branch">>(
  async (request, { params, user }) => {
    const messageId = await readMessageId(request);
    if (!messageId) {
      return errorResponse("invalid_request", 400);
    }
    const limit = await consumeRateLimit(
      `chat:branch:${user.id}`,
      CHAT_BRANCH_RATE_LIMIT,
    );
    if (!limit.allowed) {
      return errorResponse("rate_limited", 429, limit.retryAfter);
    }
    const { chatId } = await params;
    const result = await branchChat(
      user.id,
      chatId,
      messageId,
      await getRequestLocale(),
    );
    if (!result.ok) {
      return result.reason === "not-ready"
        ? errorResponse("not_ready", 409, 5)
        : errorResponse("not_found", 404);
    }
    const body = await loadChatBody(user, result.chatId);
    if (!body) {
      return errorResponse("not_found", 404);
    }
    trackFeature(user.id, "branch");
    return Response.json(body, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  },
);
