import { connection } from "next/server";
import { SearchBusyError, searchChats } from "@/lib/ai/chat/search";
import { trackFeature } from "@/lib/analytics/server";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { withUser } from "@/lib/auth/route";

/*
 * Full-text search over the signed-in user's chats (`?q=`): titles and the
 * text of their messages, archived chats included, newest first. Each
 * result carries the matching message and a highlighted snippet of it. 429
 * past the user's rate, 503 when too much is being searched at once.
 */

/** Searches per user: one per pause in typing. */
const SEARCH_RATE = { window: 60, max: 90 } as const;

function refused(error: string, status: number, retryAfter: number): Response {
  return Response.json(
    { error },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Retry-After": String(retryAfter),
      },
    },
  );
}

const search = withUser(async (request, { user }) => {
  const query = new URL(request.url).searchParams.get("q") ?? "";
  const limit = await consumeRateLimit(`chat-search:${user.id}`, SEARCH_RATE);
  if (!limit.allowed) {
    return refused("rate_limited", 429, limit.retryAfter);
  }
  trackFeature(user.id, "search");
  try {
    const items = await searchChats(user.id, query);
    return Response.json(
      { items },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof SearchBusyError) {
      return refused("busy", 503, 1);
    }
    throw error;
  }
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return search(request, context);
}
