import { withUser } from "@/lib/auth/route";
import { getChatShareSettings } from "@/lib/sharing/owner";

/*
 * The share dialog's data for one of the signed-in user's chats:
 * `ChatShareSettings` (`share: null`: not shared). Someone else's chat
 * is a 404 like a missing one. Changes go through the server actions in
 * `src/lib/sharing/actions.ts`.
 */
export const GET = withUser<RouteContext<"/api/chats/[chatId]/share">>(
  async (_request, { params, user }) => {
    const { chatId } = await params;
    const state = await getChatShareSettings(user.id, chatId);
    if (!state) {
      return Response.json(
        { error: "not_found" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return Response.json(state, { headers: { "Cache-Control": "no-store" } });
  },
);
