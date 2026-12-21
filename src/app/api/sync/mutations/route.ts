import { readJsonBody } from "@/lib/ai/chat/http";
import { withUser } from "@/lib/auth/route";
import { type PushResponse, pushRequestSchema } from "@/lib/sync/protocol";
import { pullChanges } from "@/lib/sync/server/feed";
import { applyMutations } from "@/lib/sync/server/mutations";

/*
 * The local replica's queued edits, applied in order (`applyMutations`),
 * answered with a pull from the replica's cursor taken after them, so the
 * replica sees the server's state of what it just changed.
 */
/** Twenty edits of a few hundred bytes each, with room to spare. */
const MAX_BODY_BYTES = 64 * 1024;

export const POST = withUser(async (request, { user }) => {
  let body: unknown;
  try {
    body = await readJsonBody(request, MAX_BODY_BYTES);
  } catch {
    // Not JSON, or too large: either way not a push.
    body = null;
  }
  const parsed = pushRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "invalid_request" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const results = await applyMutations(user, parsed.data.mutations);
  const response: PushResponse = {
    results,
    sync: await pullChanges(user, parsed.data.since),
  };
  return Response.json(response, {
    headers: { "Cache-Control": "no-store" },
  });
});
