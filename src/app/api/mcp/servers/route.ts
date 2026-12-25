import { withUser } from "@/lib/auth/route";
import { MAX_MCP_NAME_CHARS, MAX_MCP_SERVERS } from "@/lib/mcp/limits";
import { serversNamed } from "@/lib/mcp/store";

/*
 * `GET ?name=…&name=…&tool=…`: the user's own servers of those names, for the
 * chat: which address a request goes to, and whether one still waits for
 * the user to sign in; with `tool`, which version of it each has now.
 */
export const GET = withUser(async (request, { user }) => {
  const { searchParams } = new URL(request.url);
  const names = searchParams
    .getAll("name")
    .filter((name) => name.length <= MAX_MCP_NAME_CHARS)
    .slice(0, MAX_MCP_SERVERS);
  return Response.json(
    { servers: await serversNamed(user.id, names, searchParams.get("tool")) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
