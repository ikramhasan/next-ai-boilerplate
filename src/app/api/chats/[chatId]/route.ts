import { loadChat } from "@/lib/ai/chat/data";
import { withUser } from "@/lib/auth/route";
import { branchesOf, type ChatSnapshot } from "@/lib/chat-ui/chat-snapshot";

/*
 * The stored copy of one chat, for the open conversation to re-sync without
 * re-rendering the page: after a turn (versions, final save), after a
 * branch switch, and when a run started elsewhere. Someone else's chat is a
 * 404 like a missing one.
 */
export const GET = withUser<RouteContext<"/api/chats/[chatId]">>(
  async (_request, { params, user }) => {
    const { chatId } = await params;
    const loaded = await loadChat(user.id, chatId, {
      showUsage: user.isAdmin,
    });
    if (!loaded) {
      return Response.json(
        { error: "not_found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    const snapshot: ChatSnapshot = {
      messages: loaded.uiMessages,
      activeRunId: loaded.activeRunId,
      branches: branchesOf(loaded.messages),
      title: loaded.chat.title,
    };
    return Response.json(snapshot, {
      headers: { "Cache-Control": "no-store" },
    });
  },
);
