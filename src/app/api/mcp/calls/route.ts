import { withUser } from "@/lib/auth/route";
import { waitingCalls } from "@/lib/mcp/calls";
import { isUuid } from "@/lib/mcp/requests";

/*
 * `GET ?chat=<id>`: the chat's calls to the user's servers that are in
 * progress: how far they are, and what a server asks the user. Read by the
 * chat while such a call runs. Another user's chat has none.
 */
export const GET = withUser(async (request, { user }) => {
  const chatId = new URL(request.url).searchParams.get("chat");
  const calls = isUuid(chatId) ? await waitingCalls(user.id, chatId) : [];
  return Response.json(
    { calls },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
