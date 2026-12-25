import "server-only";
import { env } from "@/env";
import { appOrigin } from "@/lib/auth/route";

/*
 * Whether users may add their own MCP servers here, and the addresses our
 * side of their sign-in has. Read per call, never at module load.
 */

export function mcpServersEnabled(): boolean {
  return env.MCP_SERVERS_ENABLED;
}

/** Tests only: exact origins reached although they are private or http. */
export function isTestOrigin(url: URL): boolean {
  return env.MCP_TEST_ORIGINS.includes(url.origin);
}

/** Where a sign-in at a server comes back to. */
export function mcpCallbackUrl(): string {
  return `${appOrigin()}/api/mcp/callback`;
}

/**
 * Our OAuth client id where the authorization server reads clients from
 * their address (Client ID Metadata Documents): the document's own URL.
 * They fetch it over https, so there is none in development.
 */
export function mcpClientMetadataUrl(): string | undefined {
  const origin = appOrigin();
  return origin.startsWith("https://")
    ? `${origin}/api/mcp/client-metadata`
    : undefined;
}
