import { getAdminToolPayload } from "@/lib/admin/chats";
import { withAdmin } from "@/lib/auth/route";

/*
 * One tool call's input and output in a user's chat, for the run inspector.
 * Conversation content: audited like the run details it belongs to
 * (`../../route.ts`), and the same 404 for everything else.
 */
export const GET = withAdmin<
  RouteContext<"/api/admin/users/[id]/chats/[chatId]/runs/tools/[callId]">
>(async (_request, { params, admin }) => {
  const { id, chatId, callId } = await params;
  const payload = await getAdminToolPayload(admin, {
    userId: id,
    chatId,
    callId,
  });
  if (!payload) {
    return Response.json(
      { error: "not_found" },
      { status: 404, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
});
