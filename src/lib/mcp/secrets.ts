import "server-only";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { type McpServerRow, mcpServer, mcpSignIn } from "@/db/schema/mcp";
import type { OAuthSettings, OAuthStore, StoredOAuth } from "./oauth";
import { seal, unseal } from "./seal";

/*
 * The sealed columns of `mcp_server`. The only module that opens them;
 * what it returns goes into requests to the server and nowhere else.
 */

type Field = "headers" | "client-secret" | "oauth" | "answers" | "state";

/** What a sealed value belongs to (`seal.ts`): a row and a field. */
export const ownerOf = (id: string, field: Field | "sign-in") =>
  `${id}:${field}`;

export const sealHeaders = (id: string, headers: Record<string, string>) =>
  Object.keys(headers).length > 0
    ? seal(headers, ownerOf(id, "headers"))
    : null;

export const readHeaders = (row: Pick<McpServerRow, "id" | "sealedHeaders">) =>
  unseal<Record<string, string>>(
    row.sealedHeaders,
    ownerOf(row.id, "headers"),
  ) ?? {};

export const sealClientSecret = (id: string, secret: string) =>
  seal(secret, ownerOf(id, "client-secret"));

export function oauthSettings(row: McpServerRow): OAuthSettings {
  return {
    serverUrl: row.url,
    mode: row.authMode,
    clientId: row.clientId,
    clientSecret: unseal<string>(
      row.sealedClientSecret,
      ownerOf(row.id, "client-secret"),
    ),
  };
}

const oauthColumns = (serverId: string, stored: StoredOAuth) => ({
  sealedOauth: seal(stored, ownerOf(serverId, "oauth")),
  signedIn: stored.tokens !== undefined,
});

export function oauthStore(serverId: string): OAuthStore {
  return {
    read: async () => {
      const [row] = await db
        .select({ sealed: mcpServer.sealedOauth })
        .from(mcpServer)
        .where(eq(mcpServer.id, serverId));
      const version = row?.sealed ?? null;
      const owner = ownerOf(serverId, "oauth");
      return { stored: unseal<StoredOAuth>(version, owner) ?? {}, version };
    },
    write: async (stored, version) => {
      const written = await db
        .update(mcpServer)
        .set(oauthColumns(serverId, stored))
        .where(
          and(
            eq(mcpServer.id, serverId),
            sql`${mcpServer.sealedOauth} is not distinct from ${version}`,
          ),
        )
        .returning({ id: mcpServer.id });
      return written.length > 0;
    },
    lease: async (ms) => {
      const until = new Date(Date.now() + ms);
      const [mine] = await db
        .update(mcpServer)
        .set({ refreshingUntil: until })
        .where(
          and(
            eq(mcpServer.id, serverId),
            or(
              isNull(mcpServer.refreshingUntil),
              lt(mcpServer.refreshingUntil, new Date()),
            ),
          ),
        )
        .returning({ id: mcpServer.id });
      return mine
        ? async () => {
            await db
              .update(mcpServer)
              .set({ refreshingUntil: null })
              .where(
                and(
                  eq(mcpServer.id, serverId),
                  eq(mcpServer.refreshingUntil, until),
                ),
              );
          }
        : null;
    },
  };
}

/**
 * The user signed in: this replaces whatever was there. Not when they signed
 * out or changed the client meanwhile, which deletes the sign-in on its way.
 */
export async function saveSignedIn(
  serverId: string,
  stateHash: string,
  stored: StoredOAuth,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // The server's row first, like whoever signs out.
    await tx
      .select({ id: mcpServer.id })
      .from(mcpServer)
      .where(eq(mcpServer.id, serverId))
      .for("update");
    const [mine] = await tx
      .delete(mcpSignIn)
      .where(eq(mcpSignIn.stateHash, stateHash))
      .returning({ stateHash: mcpSignIn.stateHash });
    if (!mine) {
      return false;
    }
    await tx
      .update(mcpServer)
      .set({ ...oauthColumns(serverId, stored), wantedScope: null })
      .where(eq(mcpServer.id, serverId));
    return true;
  });
}
