import { reconnectToChat } from "@/lib/ai/chat/reconnect";
import { withUser } from "@/lib/auth/route";

/*
 * Reconnect to one run of the chat (what the transport does after a cut
 * POST, when the run may already have finished). The run must belong to
 * this chat and the chat to the caller; otherwise 404.
 */
export const GET = withUser<
  RouteContext<"/api/chat/[chatId]/runs/[runId]/stream">
>(async (request, { params, user }) => {
  const { chatId, runId } = await params;
  return reconnectToChat(request, user, { chatId, runId });
});
