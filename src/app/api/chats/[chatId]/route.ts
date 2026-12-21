import { withUser } from "@/lib/auth/route";
import { loadChatBody } from "@/lib/sync/server/body";

/*
 * The stored copy of one chat (`ChatBody`): for the open conversation to
 * re-sync without re-rendering the page (after a turn, a branch switch, a
 * run started elsewhere), and for the local replica to keep. Someone
 * else's chat is a 404 like a missing one.
 */

export const GET = withUser<RouteContext<"/api/chats/[chatId]">>(
  async (_request, { params, user }) => {
    const body = await loadChatBody(user, (await params).chatId);
    if (!body) {
      return Response.json(
        { error: "not_found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(body, {
      headers: { "Cache-Control": "no-store" },
    });
  },
);
