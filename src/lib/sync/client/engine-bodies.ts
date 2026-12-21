import type { ChatBody } from "@/lib/sync/protocol";
import { type EngineContext, isStatus } from "./engine-context";
import { handleUnauthorized, persistWrite } from "./engine-local";

/*
 * Chat bodies: memory (the last 30 used), then IndexedDB (200 bodies,
 * ~100 MB), then `/api/chats/<id>`. A body is stale when the list row's
 * `contentVersion` is higher; pulls never fetch bodies themselves, the
 * app asks (`refreshStaleBodies` when idle, `loadBody` with `refresh`).
 */

export function isBodyStale(ctx: EngineContext, id: string): boolean {
  const version = ctx.bodies.versionOf(id);
  const row = ctx.replica.chats.get(id) ?? ctx.replica.locals.get(id);
  return (
    version !== undefined && row !== undefined && version < row.contentVersion
  );
}

export function putBody(ctx: EngineContext, body: ChatBody) {
  if (ctx.stopped || ctx.bodies.put(body) !== body) {
    return;
  }
  void persistWrite(ctx, async (handle) => {
    if (await handle.putBody(body)) {
      await handle.evictBodies({ protect: ctx.bodies.idsByRecency() });
    }
  });
}

async function requestBody(
  ctx: EngineContext,
  id: string,
): Promise<ChatBody | null> {
  const gen = ctx.generation;
  try {
    const body = await ctx.fetchJson<ChatBody>(
      `/api/chats/${encodeURIComponent(id)}`,
    );
    if (gen !== ctx.generation) {
      throw new Error("sync: the replica changed owner");
    }
    putBody(ctx, body);
    return ctx.bodies.get(id) ?? body;
  } catch (error) {
    if (isStatus(error, 404)) {
      ctx.bodies.delete(id);
      void persistWrite(ctx, (handle) => handle.deleteBody(id));
      return null;
    }
    if (isStatus(error, 401)) {
      await handleUnauthorized(ctx);
    }
    throw error;
  }
}

/** The network, deduplicated per chat. */
function fetchBody(ctx: EngineContext, id: string): Promise<ChatBody | null> {
  const existing = ctx.bodyFetches.get(id);
  if (existing) {
    return existing;
  }
  const request = requestBody(ctx, id).finally(() => {
    ctx.bodyFetches.delete(id);
  });
  ctx.bodyFetches.set(id, request);
  return request;
}

/** Memory, then IndexedDB; never the network. */
export async function loadLocalBody(
  ctx: EngineContext,
  id: string,
): Promise<ChatBody | undefined> {
  const memory = ctx.bodies.get(id);
  if (memory) {
    return memory;
  }
  const handle = ctx.db;
  const gen = ctx.generation;
  const stored = handle
    ? await handle.getBody(id).catch(() => undefined)
    : undefined;
  if (stored && gen === ctx.generation) {
    return ctx.bodies.put(stored);
  }
  return undefined;
}

export async function loadBody(
  ctx: EngineContext,
  id: string,
  refresh: boolean,
): Promise<ChatBody | null> {
  if (!refresh) {
    const local = await loadLocalBody(ctx, id);
    if (local) {
      return local;
    }
  }
  return fetchBody(ctx, id);
}

export function prefetchBody(ctx: EngineContext, id: string) {
  if (ctx.stopped || ctx.offline || !ctx.deps.isOnline()) {
    return;
  }
  // A chat this tab just started is not on the server until its first
  // message is saved: asking for it then is a 404 in the console.
  if (!ctx.replica.chats.has(id)) {
    return;
  }
  if (ctx.bodies.has(id) && !isBodyStale(ctx, id)) {
    return;
  }
  void loadBody(ctx, id, false)
    .then((body) => (body && isBodyStale(ctx, id) ? fetchBody(ctx, id) : body))
    .catch(() => undefined);
}

export async function refreshStaleBodies(ctx: EngineContext, max: number) {
  if (ctx.stopped || !ctx.deps.isOnline()) {
    return;
  }
  const stale = ctx.bodies
    .idsByRecency()
    .filter((id) => isBodyStale(ctx, id))
    .slice(0, max);
  for (const id of stale) {
    await fetchBody(ctx, id).catch(() => undefined);
  }
}
