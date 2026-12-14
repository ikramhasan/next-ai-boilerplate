import { getMessageTrace } from "@/lib/ai/chat/data";
import { withUser } from "@/lib/auth/route";

/*
 * The run inspector's data for one assistant message, loaded when the
 * inspector opens. Another user's message is a 404 like a missing one.
 */
export const GET = withUser<
  RouteContext<"/api/chats/messages/[messageId]/trace">
>(async (_request, { params, user }) => {
  const { messageId } = await params;
  const trace = await getMessageTrace(user.id, messageId);
  if (!trace) {
    return Response.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(trace, { headers: { "Cache-Control": "no-store" } });
});
