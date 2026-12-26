import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { validateAuthorizationResponseIssuer } from "@modelcontextprotocol/client";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { mcpServer } from "@/db/schema/mcp";
import { McpError } from "./errors";
import { beginSignIn, finishSignIn, type PendingSignIn } from "./oauth";
import { unseal } from "./seal";
import { oauthSettings, oauthStore, ownerOf, saveSignedIn } from "./secrets";
import { findServer, refreshServer, saveSignIn, takeSignIn } from "./store";

/*
 * Signing in at a server: started by the user on our page, finished by the
 * browser that comes back to `/api/mcp/callback`.
 *
 * `state` is 32 random bytes, stored as its hash with the user, the session
 * and the server it was made for, good once and for ten minutes. A callback
 * that a session did not start (someone else's code, a replay, a link sent
 * to a victim) finds nothing, and nothing happens.
 */

const hashOf = (state: string) =>
  createHash("sha256").update(state).digest("base64url");

/** The page to send the user's browser to; null: no such server. */
export async function startSignIn(
  userId: string,
  sessionId: string,
  serverId: string,
): Promise<URL | null> {
  const row = await findServer(userId, serverId);
  if (!row) {
    return null;
  }
  const { stored } = await oauthStore(row.id).read();
  const state = randomBytes(32).toString("base64url");
  // What it had plus what it asked for since: a new token must not lose
  // what the old one could do.
  const scope = row.wantedScope
    ? [
        ...new Set(
          `${stored.tokens?.scope ?? ""} ${row.wantedScope}`
            .split(" ")
            .filter(Boolean),
        ),
      ].join(" ")
    : null;
  const { url, pending } = await beginSignIn(oauthSettings(row), stored, {
    state,
    scope,
  });
  await saveSignIn({
    stateHash: hashOf(state),
    serverId: row.id,
    userId,
    sessionId,
    pending,
  });
  return url;
}

export type SignInResult =
  | { ok: true; serverId: string }
  /** `serverId` null: nothing this session started. */
  | { ok: false; serverId: string | null };

export async function completeSignIn(
  userId: string,
  sessionId: string,
  params: URLSearchParams,
): Promise<SignInResult> {
  const state = params.get("state");
  const taken = state
    ? await takeSignIn({ stateHash: hashOf(state), userId, sessionId })
    : null;
  const pending = taken
    ? unseal<PendingSignIn>(taken.sealed, ownerOf(taken.stateHash, "sign-in"))
    : null;
  const row = taken ? await findServer(userId, taken.serverId) : null;
  if (!(taken && pending && row)) {
    return { ok: false, serverId: null };
  }
  const failed: SignInResult = { ok: false, serverId: row.id };
  const metadata = pending.oauth.discovery?.authorizationServerMetadata;
  const iss = params.get("iss") ?? undefined;
  const code = params.get("code");
  try {
    // Before anything else in the answer counts, an error included.
    validateAuthorizationResponseIssuer({
      iss,
      expectedIssuer: metadata?.issuer,
      issParameterSupported:
        metadata?.authorization_response_iss_parameter_supported === true,
    });
    if (!code || params.has("error")) {
      return failed;
    }
    const stored = await finishSignIn(oauthSettings(row), pending, {
      code,
      iss,
    });
    if (!(await saveSignedIn(row.id, taken.stateHash, stored))) {
      return failed;
    }
  } catch (error) {
    if (error instanceof McpError) {
      await db
        .update(mcpServer)
        .set({ problem: error.problem })
        .where(eq(mcpServer.id, row.id));
    }
    return failed;
  }
  const signedIn = await findServer(userId, row.id);
  const reached = signedIn ? await refreshServer(signedIn) : null;
  return reached?.status === "ready" ? { ok: true, serverId: row.id } : failed;
}
