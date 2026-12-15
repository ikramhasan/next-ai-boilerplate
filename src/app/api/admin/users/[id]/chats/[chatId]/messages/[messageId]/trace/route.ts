import { getRequestLocale } from "@/i18n/server";
import { getAdminMessageTrace } from "@/lib/admin/chats";
import { withAdmin } from "@/lib/auth/route";

/*
 * The run inspector's data for an answer in a user's chat, for an admin's
 * read-only view of it. A trace carries tool inputs and outputs
 * (conversation content), so it goes through `src/lib/admin/chats.ts` and
 * records the `chat.view` of that chat. Everyone who is not an admin, and
 * a message that is not in that chat of that user, gets the 404.
 */
export const GET = withAdmin<
  RouteContext<"/api/admin/users/[id]/chats/[chatId]/messages/[messageId]/trace">
>(async (_request, { params, admin }) => {
  const { id, chatId, messageId } = await params;
  const trace = await getAdminMessageTrace(
    admin,
    { userId: id, chatId, messageId },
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
