import { connection } from "next/server";
import { listChats } from "@/lib/ai/chat/data";
import { withUser } from "@/lib/auth/route";

/*
 * The signed-in user's conversations for the sidebar, as JSON:
 * `?query=` (title search), `?archived=1`, `?limit=` (1-100) and
 * `?cursor=` (from `nextCursor`). The first page is rendered on the server;
 * the client refetches through here to keep the list current.
 */
const list = withUser(async (request, { user }) => {
  const params = new URL(request.url).searchParams;
  const limit = Number(params.get("limit") ?? "30");
  const page = await listChats(user.id, {
    query: params.get("query")?.slice(0, 200) || undefined,
    archived: params.get("archived") === "1",
    limit: Number.isFinite(limit) ? limit : 30,
    cursor: params.get("cursor") || undefined,
  });
  return Response.json(page, { headers: { "Cache-Control": "no-store" } });
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return list(request, context);
}
