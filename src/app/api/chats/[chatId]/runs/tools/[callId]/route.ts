import { getChatToolPayload } from "@/lib/ai/chat/run-details";
import { withUser } from "@/lib/auth/route";

const notFound = () =>
  Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );

/*
 * One tool call's input and output, loaded when its row is opened in the
 * run inspector. The same rules as the chat's run details (`../../route.ts`).
 */
export const GET = withUser<
  RouteContext<"/api/chats/[chatId]/runs/tools/[callId]">
>(async (_request, { params, user }) => {
  if (!user.isAdmin) {
    return notFound();
  }
  const { chatId, callId } = await params;
  const payload = await getChatToolPayload(user.id, chatId, callId);
  if (!payload) {
    return notFound();
  }
  return Response.json(payload, { headers: { "Cache-Control": "no-store" } });
});
