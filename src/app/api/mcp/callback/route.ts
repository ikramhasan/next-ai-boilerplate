import { appOrigin, withUser } from "@/lib/auth/route";
import { getCurrentSession } from "@/lib/auth/session";
import { mcpServersEnabled } from "@/lib/mcp/config";
import { completeSignIn } from "@/lib/mcp/sign-in";

/*
 * Where an authorization server sends the browser back to. The query proves
 * nothing by itself: `completeSignIn` acts only on a sign-in this very
 * session started. Whatever happens, the browser moves on to a page of ours
 * whose address holds no code.
 */

function goTo(path: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(path, appOrigin()).href,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export const GET = withUser(async (request, { user }) => {
  const current = await getCurrentSession();
  if (!(mcpServersEnabled() && current)) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  const result = await completeSignIn(
    user.id,
    current.session.id,
    new URL(request.url).searchParams,
  );
  if (!result.serverId) {
    return goTo("/connections?signin=expired");
  }
  return goTo(
    `/connections/servers/${result.serverId}?signin=${result.ok ? "done" : "failed"}`,
  );
});
