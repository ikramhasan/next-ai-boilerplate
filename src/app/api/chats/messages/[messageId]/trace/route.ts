import { getRequestLocale } from "@/i18n/server";
import { getMessageTrace } from "@/lib/ai/chat/data";
import { withAdmin } from "@/lib/auth/route";

/*
 * The run inspector's data for one assistant message, loaded when the
 * inspector opens. Admins only (usage and traces are admin data): everyone
 * else gets a 404, as for a missing message. An admin still only sees the
 * traces of their own messages; another user's message is a 404 like a
 * missing one.
 */
export const GET = withAdmin<
  RouteContext<"/api/chats/messages/[messageId]/trace">
>(async (_request, { params, admin }) => {
  const { messageId } = await params;
  const trace = await getMessageTrace(
    admin.user.id,
    messageId,
    await getRequestLocale(),
  );
  if (!trace) {
    return Response.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(trace, { headers: { "Cache-Control": "no-store" } });
});
