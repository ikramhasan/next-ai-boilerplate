import "server-only";
import { and, asc, count, eq, gt, inArray, lt, ne, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import {
  type McpServerRow,
  mcpServer,
  mcpSignIn,
  mcpToolRule,
} from "@/db/schema/mcp";
import { log } from "@/lib/log";
import { buildCatalogue } from "./catalogue";
import { type ServerConnection, serverError, withServer } from "./connection";
import { McpClientNeededError, McpError, McpSignInError } from "./errors";
import {
  MAX_MCP_LISTS_BYTES,
  MAX_MCP_SERVERS,
  MCP_CATALOGUE_TTL,
  MCP_REFRESHES_AT_ONCE,
  MCP_TIMEOUTS,
} from "./limits";
import { revokeTokens } from "./oauth";
import { seal } from "./seal";
import {
  oauthSettings,
  oauthStore,
  ownerOf,
  readHeaders,
  sealClientSecret,
  sealHeaders,
} from "./secrets";
import {
  EMPTY_CATALOGUE,
  type McpAuthMode,
  type McpCatalogue,
  type McpServerDetail,
  type McpServerSummary,
  type NamedServer,
} from "./types";
import { displayAddress } from "./url";

/*
 * A user's MCP servers in Postgres. Every query filters by the user id it is
 * given (the session's, or the run owner's): someone else's server looks
 * exactly like a missing one.
 */

const owned = (userId: string, id: string) =>
  and(eq(mcpServer.id, id), eq(mcpServer.userId, userId));

export async function findServer(
  userId: string,
  id: string,
): Promise<McpServerRow | null> {
  const [row] = await db.select().from(mcpServer).where(owned(userId, id));
  return row ?? null;
}

/** By the name the model knows it by; a server switched off is not there. */
export async function findServerByName(
  userId: string,
  name: string,
): Promise<McpServerRow | null> {
  const [row] = await db
    .select()
    .from(mcpServer)
    .where(
      and(
        eq(mcpServer.userId, userId),
        eq(mcpServer.enabled, true),
        sql`lower(${mcpServer.name}) = lower(${name.trim()})`,
      ),
    );
  return row ?? null;
}

async function listServerRows(userId: string): Promise<McpServerRow[]> {
  return db
    .select()
    .from(mcpServer)
    .where(eq(mcpServer.userId, userId))
    .orderBy(asc(mcpServer.createdAt), asc(mcpServer.id));
}

/** Whether a turn offers the tools: the user has a server switched on. */
export async function hasEnabledServer(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: mcpServer.id })
    .from(mcpServer)
    .where(and(eq(mcpServer.userId, userId), eq(mcpServer.enabled, true)))
    .limit(1);
  return row !== undefined;
}

function summaryOf(
  row: Pick<
    McpServerRow,
    "id" | "name" | "url" | "enabled" | "status" | "problem" | "toolCount"
  >,
): McpServerSummary {
  return {
    id: row.id,
    name: row.name,
    host: displayAddress(row.url),
    enabled: row.enabled,
    status: row.status,
    problem: row.problem,
    toolCount: row.toolCount,
  };
}

export async function listServers(userId: string): Promise<McpServerSummary[]> {
  const rows = await db
    .select({
      id: mcpServer.id,
      name: mcpServer.name,
      url: mcpServer.url,
      enabled: mcpServer.enabled,
      status: mcpServer.status,
      problem: mcpServer.problem,
      toolCount: mcpServer.toolCount,
    })
    .from(mcpServer)
    .where(eq(mcpServer.userId, userId))
    .orderBy(asc(mcpServer.createdAt), asc(mcpServer.id));
  return rows.map(summaryOf);
}

async function allowedTools(serverId: string): Promise<Map<string, string>> {
  const rules = await db
    .select({ name: mcpToolRule.toolName, print: mcpToolRule.fingerprint })
    .from(mcpToolRule)
    .where(eq(mcpToolRule.serverId, serverId));
  return new Map(rules.map((rule) => [rule.name, rule.print]));
}

export async function serverDetail(
  userId: string,
  id: string,
): Promise<McpServerDetail | null> {
  const row = await findServer(userId, id);
  if (!row) {
    return null;
  }
  const allowed = await allowedTools(row.id);
  return {
    ...summaryOf(row),
    headerNames: row.headerNames,
    authMode: row.authMode,
    clientId: row.clientId,
    hasClientSecret: row.sealedClientSecret !== null,
    signedIn: row.signedIn,
    tools: row.catalogue.tools.map((tool) => ({
      name: tool.name,
      title: tool.title ?? null,
      description: tool.description ?? null,
      readOnlyHint: tool.readOnlyHint === true,
      allowed: allowed.get(tool.name) === tool.fingerprint,
      fingerprint: tool.fingerprint,
    })),
    prompts: row.catalogue.prompts,
    completions: row.catalogue.completions,
  };
}

export type ServerRefusal = "full" | "name-taken" | "not-found";

const isNameTaken = (error: unknown) =>
  [error, (error as { cause?: unknown } | null)?.cause].some(
    (entry) =>
      (entry as { constraint?: unknown } | null | undefined)?.constraint ===
      "mcp_server_user_id_name_key",
  );

export interface NewServer {
  name: string;
  url: string;
  headers: Record<string, string>;
  authMode: McpAuthMode;
  clientId: string | null;
  clientSecret: string | null;
}

/** Add a server; it is not reached yet (`refreshServer`). */
export async function createServer(
  userId: string,
  input: NewServer,
): Promise<McpServerRow | ServerRefusal> {
  const id = crypto.randomUUID();
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`mcp-servers:${userId}`}, 0))`,
      );
      const [have] = await tx
        .select({ servers: count() })
        .from(mcpServer)
        .where(eq(mcpServer.userId, userId));
      if ((have?.servers ?? 0) >= MAX_MCP_SERVERS) {
        return "full" as const;
      }
      const [row] = await tx
        .insert(mcpServer)
        .values({
          id,
          userId,
          name: input.name,
          url: input.url,
          headerNames: Object.keys(input.headers),
          sealedHeaders: sealHeaders(id, input.headers),
          authMode: input.authMode,
          clientId: input.clientId,
          sealedClientSecret: input.clientSecret
            ? sealClientSecret(id, input.clientSecret)
            : null,
          status: "failed",
          problem: "unreachable",
          catalogue: EMPTY_CATALOGUE,
        })
        .returning();
      if (!row) {
        throw new Error("The server was not stored.");
      }
      return row;
    });
  } catch (error) {
    if (isNameTaken(error)) {
      return "name-taken";
    }
    throw error;
  }
}

export interface ServerChange {
  name: string;
  /** A null value keeps the saved one of that name. */
  headers: { name: string; value: string | null }[];
  authMode: McpAuthMode;
  clientId: string | null;
  /** Null keeps the saved one. */
  clientSecret: string | null;
}

function changedHeaders(
  row: McpServerRow,
  headers: ServerChange["headers"],
): Record<string, string> {
  const saved = new Map(
    Object.entries(readHeaders(row)).map(([name, value]) => [
      name.toLowerCase(),
      value,
    ]),
  );
  return Object.fromEntries(
    headers.flatMap(({ name, value }) => {
      const kept = value ?? saved.get(name.toLowerCase());
      return kept === undefined ? [] : [[name, kept]];
    }),
  );
}

function changedClient(row: McpServerRow, change: ServerChange) {
  const same =
    change.clientId === row.clientId && change.authMode === row.authMode;
  if (change.clientSecret) {
    const secret = sealClientSecret(row.id, change.clientSecret);
    return { sameClient: false, secret };
  }
  return { sameClient: same, secret: same ? row.sealedClientSecret : null };
}

/**
 * Change a server. Not its address: saved secrets only ever go where they
 * were meant to when they were typed.
 */
export async function changeServer(
  userId: string,
  id: string,
  change: ServerChange,
): Promise<McpServerRow | ServerRefusal> {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(mcpServer)
        .where(owned(userId, id))
        .for("update");
      if (!row) {
        return "not-found" as const;
      }
      const headers = changedHeaders(row, change.headers);
      const { sameClient, secret } = changedClient(row, change);
      const [updated] = await tx
        .update(mcpServer)
        .set({
          name: change.name,
          headerNames: Object.keys(headers),
          sealedHeaders: sealHeaders(id, headers),
          authMode: change.authMode,
          clientId: change.clientId,
          // Asked again if it still wants more than the user gives it.
          wantedScope: null,
          sealedClientSecret: change.clientId ? secret : null,
          // Tokens belong to the client they were given to.
          ...(sameClient ? {} : { sealedOauth: null, signedIn: false }),
        })
        .where(owned(userId, id))
        .returning();
      if (!sameClient) {
        await dropSignIns(tx, id);
      }
      return updated ?? ("not-found" as const);
    });
  } catch (error) {
    if (isNameTaken(error)) {
      return "name-taken";
    }
    throw error;
  }
}

export async function removeServer(
  userId: string,
  id: string,
): Promise<boolean> {
  const revoke = await revoker(await findServer(userId, id));
  const removed = await db
    .delete(mcpServer)
    .where(owned(userId, id))
    .returning({ id: mcpServer.id });
  await revoke();
  return removed.length > 0;
}

export async function setServerEnabled(
  userId: string,
  id: string,
  enabled: boolean,
): Promise<boolean> {
  const changed = await db
    .update(mcpServer)
    .set({ enabled })
    .where(owned(userId, id))
    .returning({ id: mcpServer.id });
  return changed.length > 0;
}

/** The tokens of a server, to revoke them once they are gone from here. */
async function revoker(row: McpServerRow | null) {
  const { stored } = row
    ? await oauthStore(row.id).read()
    : { stored: undefined };
  return async () => {
    if (row && stored?.tokens) {
      await revokeTokens(oauthSettings(row), stored);
    }
  };
}

/** Sign-ins on their way are for how the server was set up until now. */
const dropSignIns = (from: Pick<typeof db, "delete">, id: string) =>
  from.delete(mcpSignIn).where(eq(mcpSignIn.serverId, id));

/** Forget the sign-in: tokens and our registration there. */
export async function signOutOfServer(userId: string, id: string) {
  const revoke = await revoker(await findServer(userId, id));
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(mcpServer)
      .set({ sealedOauth: null, signedIn: false, wantedScope: null })
      .where(owned(userId, id))
      .returning({ id: mcpServer.id });
    if (row) {
      await dropSignIns(tx, row.id);
    }
  });
  await revoke();
}

/**
 * Let a tool run without asking, or ask again. `fingerprint` is the version
 * the user was looking at: when the server has another one by now, nothing
 * is allowed.
 */
export async function setToolAllowed(
  userId: string,
  id: string,
  toolName: string,
  { allowed, fingerprint }: { allowed: boolean; fingerprint: string },
): Promise<boolean> {
  const row = await findServer(userId, id);
  const tool = row?.catalogue.tools.find((entry) => entry.name === toolName);
  if (!(row && tool)) {
    return false;
  }
  if (!allowed) {
    await db
      .delete(mcpToolRule)
      .where(
        and(
          eq(mcpToolRule.serverId, row.id),
          eq(mcpToolRule.toolName, toolName),
        ),
      );
    return true;
  }
  if (tool.fingerprint !== fingerprint) {
    return false;
  }
  await db
    .insert(mcpToolRule)
    .values({ serverId: row.id, toolName, fingerprint })
    .onConflictDoUpdate({
      target: [mcpToolRule.serverId, mcpToolRule.toolName],
      set: { fingerprint },
    });
  return true;
}

/**
 * The same for every tool of a server. Only the tools the user was looking
 * at are allowed, and none when one of them has changed by now: a tool the
 * server adds later asks. Asking again covers every rule there is, those of
 * tools the server no longer lists included.
 */
export async function setAllToolsAllowed(
  userId: string,
  id: string,
  {
    allowed,
    tools,
  }: { allowed: boolean; tools: { name: string; fingerprint: string }[] },
): Promise<"not-found" | "changed" | null> {
  const row = await findServer(userId, id);
  if (!row) {
    return "not-found";
  }
  if (!allowed) {
    await db.delete(mcpToolRule).where(eq(mcpToolRule.serverId, row.id));
    return null;
  }
  const seen = new Map(tools.map((tool) => [tool.name, tool.fingerprint]));
  const current = new Map(
    row.catalogue.tools.map((tool) => [tool.name, tool.fingerprint]),
  );
  if ([...seen].some(([name, print]) => current.get(name) !== print)) {
    return "changed";
  }
  await db
    .insert(mcpToolRule)
    .values(
      [...seen].map(([toolName, fingerprint]) => ({
        serverId: row.id,
        toolName,
        fingerprint,
      })),
    )
    .onConflictDoUpdate({
      target: [mcpToolRule.serverId, mcpToolRule.toolName],
      set: { fingerprint: sql`excluded.fingerprint` },
    });
  return null;
}

/** Whether the user lets this very version of the tool run without asking. */
export async function isToolAllowed(
  row: McpServerRow,
  toolName: string,
): Promise<boolean> {
  const tool = row.catalogue.tools.find((entry) => entry.name === toolName);
  return (
    tool !== undefined &&
    (await allowedTools(row.id)).get(toolName) === tool.fingerprint
  );
}

/** A list the server may not have: empty then, not an error. */
async function orNone<T>(list: Promise<T>, none: T): Promise<T> {
  try {
    return await list;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === -32601) {
      return none;
    }
    throw error;
  }
}

async function readLists({ client }: ServerConnection, signal: AbortSignal) {
  const options = {
    timeout: MCP_TIMEOUTS.setup,
    signal,
    cacheMode: "refresh",
  } as const;
  const capabilities = client.getServerCapabilities();
  const [tools, resources, templates, prompts] = await Promise.all([
    orNone(client.listTools(undefined, options), { tools: [] }),
    capabilities?.resources
      ? orNone(client.listResources(undefined, options), { resources: [] })
      : { resources: [] },
    capabilities?.resources
      ? orNone(client.listResourceTemplates(undefined, options), {
          resourceTemplates: [],
        })
      : { resourceTemplates: [] },
    capabilities?.prompts
      ? orNone(client.listPrompts(undefined, options), { prompts: [] })
      : { prompts: [] },
  ]);
  const catalogue = buildCatalogue({
    tools: tools.tools,
    resources: resources.resources,
    templates: templates.resourceTemplates,
    prompts: prompts.prompts,
    completions: capabilities?.completions !== undefined,
    instructions: client.getInstructions(),
  });
  const { ttlMs } = tools as { ttlMs?: unknown };
  return { catalogue, ttlMs: typeof ttlMs === "number" ? ttlMs : null };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** Small enough to keep, as Postgres takes it; else find out again. */
function storableProtocol(protocol: unknown): unknown {
  const json = JSON.stringify(protocol);
  return json.length <= 64_000 &&
    !json.includes("\\u0000") &&
    json.isWellFormed()
    ? protocol
    : null;
}

type Outcome = Pick<McpServerRow, "status" | "problem"> & Partial<McpServerRow>;

function outcomeOf(error: unknown): Outcome {
  if (error instanceof McpSignInError) {
    return {
      status: "needs-sign-in",
      problem: null,
      ...(error.scope ? { wantedScope: error.scope } : {}),
    };
  }
  if (error instanceof McpClientNeededError) {
    return { status: "needs-client", problem: null };
  }
  return {
    status: "failed",
    problem: error instanceof McpError ? error.problem : "not-mcp",
  };
}

async function saveOutcome(
  id: string,
  outcome: PgUpdateSetSource<typeof mcpServer>,
) {
  const [row] = await db
    .update(mcpServer)
    .set(outcome)
    .where(eq(mcpServer.id, id))
    .returning();
  return row ?? null;
}

/** Note that a call could not get in. */
export async function recordServerError(id: string, error: unknown) {
  await saveOutcome(id, outcomeOf(error));
}

/**
 * Reach the server and read its lists. Never throws for what the server
 * does: the row says how it went. Null: it was removed meanwhile.
 */
export async function refreshServer(
  row: McpServerRow,
): Promise<McpServerRow | null> {
  // One deadline and one budget for all of it: every page of every list.
  const deadline = AbortSignal.timeout(MCP_TIMEOUTS.lists);
  const full = new AbortController();
  const signal = AbortSignal.any([deadline, full.signal]);
  const budget = { left: MAX_MCP_LISTS_BYTES, onEmpty: () => full.abort() };
  try {
    const read = await withServer(
      row,
      async (connection) => {
        try {
          return { ...(await readLists(connection, signal)), connection };
        } catch (error) {
          throw serverError(error, row);
        }
      },
      { signal, budget, discover: true },
    ).catch((error: unknown) => {
      if (full.signal.aborted) {
        throw new McpError("too-large");
      }
      throw deadline.aborted ? new McpError("timeout") : error;
    });
    const ttl = clamp(
      read.ttlMs ?? MCP_CATALOGUE_TTL.fallback,
      MCP_CATALOGUE_TTL.min,
      MCP_CATALOGUE_TTL.max,
    );
    return await saveOutcome(row.id, {
      // It asked for more than the user gave it: that takes a sign-in.
      status: sql`case when ${mcpServer.wantedScope} is null then 'ready' else 'needs-sign-in' end`,
      problem: null,
      transport: read.connection.transport,
      protocol: storableProtocol(read.connection.protocol),
      catalogue: read.catalogue,
      toolCount: read.catalogue.tools.length,
      staleAt: new Date(Date.now() + ttl),
    });
  } catch (error) {
    if (
      !(
        error instanceof McpError ||
        error instanceof McpSignInError ||
        error instanceof McpClientNeededError
      )
    ) {
      log.error("[mcp] could not read a server's lists", error);
    }
    return saveOutcome(row.id, {
      ...outcomeOf(error),
      // Not asked again on every message while it is down.
      staleAt: new Date(Date.now() + MCP_CATALOGUE_TTL.min),
    });
  }
}

/**
 * The user's servers for a search, their lists read again where they are
 * old. A server that does not answer keeps its last ones.
 */
export async function freshServers(userId: string): Promise<McpServerRow[]> {
  const rows = (await listServerRows(userId)).filter((row) => row.enabled);
  const now = Date.now();
  const fresh = new Map<string, McpServerRow | null>();
  const old = rows.filter((row) => row.staleAt.getTime() <= now);
  await Promise.all(
    Array.from({ length: MCP_REFRESHES_AT_ONCE }, async () => {
      for (let row = old.shift(); row; row = old.shift()) {
        fresh.set(row.id, await refreshServer(row));
      }
    }),
  );
  return rows.flatMap((row) => {
    const read = fresh.has(row.id) ? fresh.get(row.id) : row;
    return read ? [read] : [];
  });
}

export async function markStale(id: string) {
  await db
    .update(mcpServer)
    .set({ staleAt: new Date(0) })
    .where(eq(mcpServer.id, id));
}

/** What we knew of how it speaks is wrong: find out the next time. */
export async function forgetProtocol(id: string) {
  await db
    .update(mcpServer)
    .set({ staleAt: new Date(0), protocol: null })
    .where(eq(mcpServer.id, id));
}

/** The server's tool, its lists read again once when it is not there. */
export async function resolveTool(
  row: McpServerRow,
  toolName: string,
): Promise<{ row: McpServerRow; tool: McpCatalogue["tools"][number] } | null> {
  const find = (from: McpServerRow | null) =>
    from?.catalogue.tools.find((tool) => tool.name === toolName);
  const known = find(row);
  if (known) {
    return { row, tool: known };
  }
  const again = await refreshServer(row);
  const tool = find(again);
  return again && tool ? { row: again, tool } : null;
}

/** A sign-in on its way, sealed under its own id. */
export async function saveSignIn(input: {
  stateHash: string;
  serverId: string;
  userId: string;
  sessionId: string;
  pending: unknown;
}) {
  await db.delete(mcpSignIn).where(lt(mcpSignIn.expiresAt, new Date()));
  await db.insert(mcpSignIn).values({
    stateHash: input.stateHash,
    serverId: input.serverId,
    userId: input.userId,
    sessionId: input.sessionId,
    sealed: seal(input.pending, ownerOf(input.stateHash, "sign-in")),
    expiresAt: new Date(Date.now() + MCP_TIMEOUTS.signIn),
  });
}

/**
 * Take it: once, for the session that started it, while it is valid. The row
 * stays, emptied, until the tokens are saved (`saveSignedIn`): signing out
 * or changing the client meanwhile deletes it, and nothing is saved then.
 */
export async function takeSignIn(input: {
  stateHash: string;
  userId: string;
  sessionId: string;
}) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(mcpSignIn)
      .where(
        and(
          eq(mcpSignIn.stateHash, input.stateHash),
          eq(mcpSignIn.userId, input.userId),
          eq(mcpSignIn.sessionId, input.sessionId),
          gt(mcpSignIn.expiresAt, new Date()),
          ne(mcpSignIn.sealed, ""),
        ),
      )
      .for("update");
    if (row) {
      await tx
        .update(mcpSignIn)
        .set({ sealed: "" })
        .where(eq(mcpSignIn.stateHash, row.stateHash));
    }
    return row ?? null;
  });
}

/** Summaries of named servers, for the chat (`names` as stored). */
export async function serversNamed(
  userId: string,
  names: readonly string[],
  toolName: string | null = null,
): Promise<NamedServer[]> {
  if (names.length === 0) {
    return [];
  }
  const rows = await db
    .select({
      id: mcpServer.id,
      name: mcpServer.name,
      url: mcpServer.url,
      enabled: mcpServer.enabled,
      status: mcpServer.status,
      problem: mcpServer.problem,
      toolCount: mcpServer.toolCount,
      // Of the whole catalogue, which can be large, only this.
      fingerprint: sql<string | null>`(
        select tool->>'fingerprint'
        from jsonb_array_elements(${mcpServer.catalogue}->'tools') as tool
        where tool->>'name' = ${toolName}
        limit 1
      )`,
    })
    .from(mcpServer)
    .where(
      and(
        eq(mcpServer.userId, userId),
        inArray(
          sql`lower(${mcpServer.name})`,
          names.map((name) => name.toLowerCase()),
        ),
      ),
    );
  return rows.map((row) => ({
    ...summaryOf(row),
    ...(row.fingerprint ? { fingerprint: row.fingerprint } : {}),
  }));
}
