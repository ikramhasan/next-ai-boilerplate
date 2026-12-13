import { stopChat } from "@/lib/ai/chat/reconnect";
import { withUser } from "@/lib/auth/route";

/*
 * Stop the chat's active run. The run aborts its model call (within about
 * two seconds), saves the partial answer as `stopped`, and ends.
 */
export const POST = withUser<RouteContext<"/api/chat/[chatId]/stop">>(
  async (_request, { params, user }) => {
    const { chatId } = await params;
    return stopChat(user, chatId);
  },
);
