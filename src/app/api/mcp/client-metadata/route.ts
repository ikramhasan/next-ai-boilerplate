import { mcpClientMetadataUrl, mcpServersEnabled } from "@/lib/mcp/config";
import { clientMetadata } from "@/lib/mcp/oauth";

/*
 * Who this app is to the authorization servers of users' MCP servers: an
 * OAuth Client ID Metadata Document, whose address is our client id.
 * Public by nature (not `withUser`): they fetch it without a session, and it
 * holds nothing a sign-in page does not show.
 */
export function GET(): Response {
  const url = mcpServersEnabled() ? mcpClientMetadataUrl() : undefined;
  if (!url) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  return Response.json(
    { client_id: url, ...clientMetadata() },
    { headers: { "Cache-Control": "public, max-age=3600" } },
  );
}
