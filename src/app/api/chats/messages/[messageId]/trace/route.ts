import { getRequestLocale } from "@/i18n/server";
import { getMessageTrace } from "@/lib/ai/chat/data";
import { withUser } from "@/lib/auth/route";

const notFound = () =>
  Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );

/*
 * The run inspector's data for one assistant message, loaded when the
 * inspector opens. Admins only (usage and traces are admin data): signed
 * out, a 401 like every chat route; any other user, a 404, as for a
 * missing message. This route serves only the
 * admin's own messages, on the account's standing (`isAdmin`, like their
 * own usage figures), not the admin area's passkey check: it is their own
 * conversation. Another user's message is a 404 like a missing one. Traces of other users' answers (they hold tool inputs and outputs)
 * go through the audited `/api/admin/users/<id>/chats/<chatId>/messages/
 * <messageId>/trace` (`src/lib/admin/chats.ts`).
 */
export const GET = withUser<
  RouteContext<"/api/chats/messages/[messageId]/trace">
>(async (_request, { params, user }) => {
  if (!user.isAdmin) {
    return notFound();
  }
  const { messageId } = await params;
  const trace = await getMessageTrace(
    user.id,
    messageId,
    await getRequestLocale(),
  );
  if (!trace) {
    return notFound();
  }
  return Response.json(trace, { headers: { "Cache-Control": "no-store" } });
});
