import { getRequestLocale } from "@/i18n/server";
import { getMessageTrace } from "@/lib/ai/chat/data";
import { withAdmin } from "@/lib/auth/route";

/*
 * The run inspector's data for one assistant message, loaded when the
 * inspector opens. Admins only (usage and traces are admin data): everyone
 * else gets a 404, as for a missing message. This route serves only the
 * admin's own messages; another user's message is a 404 like a missing
 * one. Traces of other users' answers (they hold tool inputs and outputs)
 * go through the audited `/api/admin/users/<id>/chats/<chatId>/messages/
 * <messageId>/trace` (`src/lib/admin/chats.ts`).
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
