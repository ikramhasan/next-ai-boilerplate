import { connection } from "next/server";
import { withUser } from "@/lib/auth/route";
import { ownAccounts } from "@/lib/connections/accounts";
import { getToolkit } from "@/lib/connections/catalogue";
import { connectionsEnabled } from "@/lib/connections/config";
import {
  ConnectionsUnavailableError,
  ConnectionsUpstreamError,
} from "@/lib/connections/errors";
import { parseStatusToolkits } from "@/lib/connections/requests";
import type { ConnectionStatus } from "@/lib/connections/types";
import { log } from "@/lib/log";

/*
 * `GET /api/connections/status?toolkits=a,b,c` (at most 10 slugs): the
 * session user's status for each app, for the chat's Connect card to
 * re-read when its tab regains focus or another tab announces a change.
 *
 *   200 { toolkits: [{ slug, name, logoUrl, status }] }
 *       status: "connected" | "not-connected" | "ready"; unknown slugs, and
 *       apps that cannot be connected and are not, are left out.
 *   400 { error: "invalid_request" }  missing, malformed or > 10 slugs
 *   401 anonymous · 404 connections off · 503 the provider failed
 *
 * One accounts lookup for all of them; never cached.
 */

const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

const read = withUser(async (request, { user }) => {
  if (!connectionsEnabled()) {
    return json({ error: "not_found" }, 404);
  }
  const slugs = parseStatusToolkits(
    new URL(request.url).searchParams.get("toolkits"),
  );
  if (!slugs) {
    return json({ error: "invalid_request" }, 400);
  }
  try {
    const [toolkits, accounts] = await Promise.all([
      Promise.all(slugs.map((slug) => getToolkit(slug))),
      ownAccounts(user.id, { toolkits: slugs, statuses: ["ACTIVE"] }),
    ]);
    const connected = new Set(
      accounts
        .filter((account) => account.status === "ACTIVE")
        .map((account) => account.toolkit.slug),
    );
    const result = toolkits.flatMap((toolkit) => {
      if (!toolkit) {
        return [];
      }
      const isConnected = connected.has(toolkit.slug);
      if (!isConnected && toolkit.authKind === "unavailable") {
        return [];
      }
      let status: ConnectionStatus = "not-connected";
      if (isConnected) {
        status = "connected";
      } else if (toolkit.authKind === "none") {
        status = "ready";
      }
      return [
        {
          slug: toolkit.slug,
          name: toolkit.name,
          logoUrl: toolkit.logoUrl,
          status,
        },
      ];
    });
    return json({ toolkits: result });
  } catch (error) {
    if (
      error instanceof ConnectionsUpstreamError ||
      error instanceof ConnectionsUnavailableError
    ) {
      log.error("[connections] status lookup failed", error);
      return json({ error: "unavailable" }, 503);
    }
    throw error;
  }
});

export async function GET(request: Request, context: unknown) {
  // Per request, never prerendered at build time.
  await connection();
  return read(request, context);
}
