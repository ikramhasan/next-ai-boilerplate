import { reconnectToChat } from "@/lib/ai/chat/reconnect";
import { withUser } from "@/lib/auth/route";

/*
 * Reconnect to the chat's active run: the run is resolved on the server
 * from the chat (after the ownership check). `?startIndex=N` skips the
 * chunks the client already has. 204 when nothing is running.
 */
export const GET = withUser<RouteContext<"/api/chat/[chatId]/stream">>(
  async (request, { params, user }) => {
    const { chatId } = await params;
    return reconnectToChat(request, user, { chatId });
  },
);
