import type { PullResponse, SyncMutation } from "@/lib/sync/protocol";
import type { EngineContext, QueueMeta } from "./engine-context";
import type { LocalDb, OutboxEntry } from "./local-db";
import { isQuotaError } from "./local-db-handle";
import { applySeed, createReplica, setPending } from "./replica";
import { ACTIVE_USER_KEY } from "./tab-channel";

/*
 * The engine's local data: the pointer, the user's IndexedDB database and
 * the shared outbox. A best effort throughout: a database that does not
 * open, fails, closes or fills up leaves the engine running from memory,
 * and is reopened once on a later write.
 */

function readPointer(ctx: EngineContext): string | null {
  try {
    return ctx.deps.storage?.getItem(ACTIVE_USER_KEY) ?? null;
  } catch {
    return null;
  }
}

function writePointer(ctx: EngineContext, value: string | null) {
  try {
    if (value) {
      ctx.deps.storage?.setItem(ACTIVE_USER_KEY, value);
    } else {
      ctx.deps.storage?.removeItem(ACTIVE_USER_KEY);
    }
  } catch {
    // No storage: the next start runs from memory until its first pull.
  }
}

/** The connection is gone: run from memory (`failed`: count it). */
function dropDb(ctx: EngineContext, failed = true) {
  const handle = ctx.db;
  ctx.db = null;
  if (failed) {
    ctx.dbFailures += 1;
  }
  try {
    handle?.close();
  } catch {
    // Already closed.
  }
}

/** Opens `owner`'s database; its callbacks only ever drop that connection. */
function openDb(ctx: EngineContext, owner: string): Promise<LocalDb | null> {
  let opened: LocalDb | null = null;
  const lost = () => {
    if (opened && ctx.db === opened) {
      dropDb(ctx);
    }
  };
  return ctx.deps
    .openDb(owner, { onVersionChange: lost, onClose: lost })
    .catch(() => null)
    .then((handle) => {
      opened = handle;
      if (!handle) {
        ctx.dbFailures += 1;
      }
      return handle;
    });
}

function canPersist(ctx: EngineContext): boolean {
  return ctx.persist && ctx.userId !== null && ctx.dbFailures < 2;
}

async function rewriteFromMemory(ctx: EngineContext, handle: LocalDb) {
  const { replica } = ctx;
  if (replica.staging || replica.epoch === null) {
    // Mid-reset: the pages still to come write themselves.
    return;
  }
  await handle.rewriteAll({
    cursor: replica.cursor,
    epoch: replica.epoch,
    chats: [...replica.chats.values()],
  });
}

async function saveUnsaved(ctx: EngineContext, handle: LocalDb) {
  for (const mutation of ctx.replica.pending) {
    const meta = ctx.queue.get(mutation.id);
    if (meta && meta.key === null && meta.confirmedSeq === null) {
      meta.key = await handle.enqueue(mutation);
    }
  }
}

/** The open database for the current owner, opening it if allowed. */
function ensureDb(ctx: EngineContext): Promise<LocalDb | null> {
  const owner = ctx.userId;
  if (!canPersist(ctx) || owner === null) {
    return Promise.resolve(null);
  }
  if (ctx.db?.userId === owner) {
    return Promise.resolve(ctx.db);
  }
  if (ctx.stopped) {
    // Writes queued before stop() finish on the open connection; none
    // opens a new one.
    return Promise.resolve(null);
  }
  if (ctx.dbOpening) {
    return ctx.dbOpening;
  }
  const gen = ctx.generation;
  ctx.dbOpening = openDb(ctx, owner).then(async (handle) => {
    ctx.dbOpening = null;
    if (!handle) {
      return null;
    }
    if (gen !== ctx.generation || owner !== ctx.userId || !canPersist(ctx)) {
      handle.close();
      return null;
    }
    ctx.db = handle;
    // Opened after memory moved on (no pointer at start, a reopen): bring
    // it up to date and hand it the edits queued meanwhile.
    await rewriteFromMemory(ctx, handle);
    await saveUnsaved(ctx, handle);
    await reloadPending(ctx);
    return handle;
  });
  return ctx.dbOpening;
}

async function evictHalf(ctx: EngineContext, handle: LocalDb) {
  const count = await handle.countBodies();
  await handle.evictBodies({
    maxCount: Math.floor(count / 2),
    protect: ctx.bodies.idsByRecency(),
  });
}

/**
 * Queues a write after the ones before it. A quota error evicts half the
 * bodies and retries once; any other failure drops the connection.
 */
export function persistWrite(
  ctx: EngineContext,
  write: (handle: LocalDb) => Promise<unknown>,
): Promise<unknown> {
  const gen = ctx.generation;
  ctx.persistChain = ctx.persistChain.then(async () => {
    if (gen !== ctx.generation) {
      return;
    }
    const handle = await ensureDb(ctx);
    if (!handle) {
      return;
    }
    try {
      await write(handle);
    } catch (error) {
      if (!isQuotaError(error)) {
        dropDb(ctx);
        return;
      }
      try {
        await evictHalf(ctx, handle);
        await write(handle);
      } catch {
        dropDb(ctx);
      }
    }
  });
  return ctx.persistChain;
}

export function persistPull(
  ctx: EngineContext,
  response: PullResponse,
  since: number,
) {
  return persistWrite(ctx, async (handle) => {
    const outcome = await handle.persistPull({
      since,
      cursor: response.cursor,
      epoch: response.epoch,
      reset: response.reset,
      chats: response.chats,
      deleted: response.deleted,
    });
    if (outcome === "gap") {
      await rewriteFromMemory(ctx, handle);
    }
  });
}

/**
 * The pending list after reading the shared outbox: edits confirmed here
 * (kept until their pull), then the stored ones in order, then this tab's
 * not stored yet. An edit stored before and gone now was sent by another
 * tab. Updates `queue` to match.
 */
function mergePending(
  pending: readonly SyncMutation[],
  queue: Map<string, QueueMeta>,
  entries: readonly OutboxEntry[],
): SyncMutation[] {
  const stored = new Set(entries.map((entry) => entry.mutation.id));
  const confirmed = pending.filter(
    (mutation) => (queue.get(mutation.id)?.confirmedSeq ?? null) !== null,
  );
  const unsaved = pending.filter((mutation) => {
    const meta = queue.get(mutation.id);
    return (
      meta?.key === null &&
      meta.confirmedSeq === null &&
      !stored.has(mutation.id)
    );
  });
  const known = new Set(confirmed.map((mutation) => mutation.id));
  const fromStore = entries.filter((entry) => !known.has(entry.mutation.id));
  for (const entry of fromStore) {
    const meta = queue.get(entry.mutation.id);
    queue.set(entry.mutation.id, {
      key: entry.key,
      failures: Math.max(meta?.failures ?? 0, entry.failures),
      confirmedSeq: null,
    });
  }
  const next = [
    ...confirmed,
    ...fromStore.map((entry) => entry.mutation),
    ...unsaved,
  ];
  const ids = new Set(next.map((mutation) => mutation.id));
  for (const id of [...queue.keys()]) {
    if (!ids.has(id)) {
      queue.delete(id);
    }
  }
  return next;
}

/** Reads the shared outbox into `pending` (other tabs queue and send too). */
export async function reloadPending(ctx: EngineContext) {
  const handle = ctx.db;
  if (!handle) {
    return;
  }
  const gen = ctx.generation;
  let entries: OutboxEntry[];
  try {
    entries = await handle.peek();
  } catch {
    return;
  }
  if (gen !== ctx.generation) {
    return;
  }
  const pending = mergePending(ctx.replica.pending, ctx.queue, entries);
  ctx.replica = setPending(ctx.replica, pending);
  ctx.notify();
}

/** Stores an edit in the outbox (when there is a database). */
export function enqueue(ctx: EngineContext, mutation: SyncMutation) {
  return persistWrite(ctx, async (handle) => {
    const meta = ctx.queue.get(mutation.id);
    if (meta && meta.key === null) {
      meta.key = await handle.enqueue(mutation);
      ctx.channel?.postMessage({ type: "outbox" });
    }
  });
}

/** Removes settled edits from the outbox. */
export function removeFromOutbox(
  ctx: EngineContext,
  mutations: readonly SyncMutation[],
) {
  const keys = mutations.flatMap((mutation) => {
    const key = ctx.queue.get(mutation.id)?.key;
    return key === null || key === undefined ? [] : [key];
  });
  if (keys.length === 0) {
    return Promise.resolve();
  }
  return persistWrite(ctx, (handle) => handle.remove(keys));
}

/** The server named the user: another one's replica is dropped unseen. */
export function becomeOwner(ctx: EngineContext, next: string) {
  const previous = ctx.userId;
  if (previous !== null && previous !== next) {
    // Never show another user's chats, never send their queue.
    ctx.dropMemory();
    dropDb(ctx, false);
    ctx.dbFailures = 0;
    void ctx.deps.deleteDb(previous).catch(() => undefined);
  }
  ctx.userId = next;
  if (ctx.persist) {
    writePointer(ctx, next);
  }
}

/** Applies the server's `persist` switch. */
export function setPersist(ctx: EngineContext, persist: boolean) {
  if (persist === ctx.persist) {
    return;
  }
  ctx.persist = persist;
  if (persist) {
    // Back on: the next write opens the database and fills it.
    ctx.dbFailures = 0;
    writePointer(ctx, ctx.userId);
    return;
  }
  dropDb(ctx, false);
  writePointer(ctx, null);
  if (ctx.userId) {
    void ctx.deps.deleteDb(ctx.userId).catch(() => undefined);
  }
}

/** Drops memory and the connection, and forgets the user (no wipe). */
export function forgetEverything(ctx: EngineContext) {
  ctx.halt();
  ctx.dropMemory();
  dropDb(ctx, false);
  ctx.userId = null;
  ctx.notify();
}

/** A 401: wipe everything local, then tell the app. */
export async function handleUnauthorized(ctx: EngineContext) {
  if (ctx.stopped) {
    return;
  }
  forgetEverything(ctx);
  await ctx.deps.wipe().catch(() => undefined);
  ctx.emit("unauthorized");
}

/**
 * Reads the pointer's database into memory, keeping anything seeded or
 * queued before it arrived. No pointer: memory only until a pull.
 */
export async function loadLocal(ctx: EngineContext) {
  const pointer = readPointer(ctx);
  if (!pointer) {
    return;
  }
  ctx.userId = pointer;
  const handle = await openDb(ctx, pointer);
  if (!handle) {
    return;
  }
  if (ctx.stopped || ctx.userId !== pointer) {
    handle.close();
    return;
  }
  ctx.db = handle;
  let contents: Awaited<ReturnType<LocalDb["loadAll"]>>;
  try {
    contents = await handle.loadAll();
  } catch {
    dropDb(ctx);
    return;
  }
  const seeded = [...ctx.replica.chats.values()];
  const pending = mergePending(ctx.replica.pending, ctx.queue, contents.outbox);
  const stored = createReplica({
    chats: contents.chats,
    cursor: contents.cursor,
    epoch: contents.epoch,
    pending,
  });
  ctx.replica = applySeed(
    { ...stored, locals: ctx.replica.locals, overlays: ctx.replica.overlays },
    seeded,
    ctx.deps.now(),
  );
  await saveUnsaved(ctx, handle).catch(() => dropDb(ctx));
}

/** After stop(): close once the queued writes are done. */
export function closeWhenIdle(ctx: EngineContext) {
  const handle = ctx.db;
  void ctx.persistChain.then(() => {
    if (handle && ctx.db === handle) {
      dropDb(ctx, false);
    }
  });
}
