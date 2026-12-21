import { connection } from "next/server";
import { withUser } from "@/lib/auth/route";
import { pullChanges } from "@/lib/sync/server/feed";

/*
 * The local replica's pull (`src/lib/sync/protocol.ts`): the signed-in
 * user's chats that changed after `?since=` (the replica's cursor). A
 * missing or malformed `since` is 0: everything.
 */
const pull = withUser(async (request, { user }) => {
  const since = Number(new URL(request.url).searchParams.get("since"));
  const response = await pullChanges(
    user,
    Number.isSafeInteger(since) && since > 0 ? since : 0,
  );
  return Response.json(response, {
    headers: { "Cache-Control": "no-store" },
  });
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return pull(request, context);
}
