import { connection } from "next/server";
import { searchChats } from "@/lib/ai/chat/search";
import { trackFeature } from "@/lib/analytics/server";
import { withUser } from "@/lib/auth/route";

/*
 * Full-text search over the signed-in user's chats (`?q=`): titles and the
 * text of their messages, archived chats included, newest first. Each
 * result carries the matching message and a highlighted snippet of it.
 */
const search = withUser(async (request, { user }) => {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  trackFeature(user.id, "search");
  const items = await searchChats(user.id, query);
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return search(request, context);
}
