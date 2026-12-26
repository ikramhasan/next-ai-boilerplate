import { getRequestLocale } from "@/i18n/server";
import { getAdminChatRuns } from "@/lib/admin/chats";
import { withAdmin } from "@/lib/auth/route";

/*
 * The run inspector's data for a user's chat, opened from the user's chat
 * list or the read-only view. It quotes the conversation, so it goes
 * through `src/lib/admin/chats.ts` and records the `chat.view` of that
 * chat. Everyone who is not an admin, and a chat that is not that user's,
 * gets the 404.
 */
export const GET = withAdmin<
  RouteContext<"/api/admin/users/[id]/chats/[chatId]/runs">
>(async (_request, { params, admin }) => {
  const { id, chatId } = await params;
  const details = await getAdminChatRuns(
    admin,
    { userId: id, chatId },
    await getRequestLocale(),
  );
  if (!details) {
    return Response.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(details, { headers: { "Cache-Control": "no-store" } });
});
