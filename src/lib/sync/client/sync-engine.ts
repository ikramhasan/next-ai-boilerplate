import { log } from "@/lib/log";
import {
  type ChatBody,
  type SyncChat,
  type SyncMutation,
  syncMutationSchema,
} from "@/lib/sync/protocol";
import {
  isBodyStale as bodyIsStale,
  putBody as keepBody,
  loadBody,
  loadLocalBody,
  prefetchBody as prefetch,
  refreshStaleBodies as refreshStale,
} from "./engine-bodies";
import {
  EngineContext,
  type SyncEvents,
  type SyncSnapshot,
} from "./engine-context";
import { resolveDeps, type SyncEngineDeps } from "./engine-deps";
import {
  closeWhenIdle,
  enqueue,
  forgetEverything,
  handleUnauthorized,
  loadLocal,
  reloadPending,
} from "./engine-local";
import { flush, sendable } from "./engine-outbox";
import { requestPull, schedulePoll } from "./engine-pull";
import { startEventsStream } from "./events-stream";
import {
  addLocal,
  addPending,
  applySeed,
  type ChatPatch,
  type OverlayUntil,
  removeLocal,
  setOverlay,
} from "./replica";
import { SYNC_CHANNEL, type TabMessage } from "./tab-channel";

/*
 * The local replica's engine: one per browser tab, started from an effect
 * (never on the server: all state lives in the instance, so two users can
 * never share it). It keeps the signed-in user's chat list in memory,
 * mirrored to IndexedDB when it can be, and converges on Postgres:
 *
 * - Start: the database named by the pointer (`replica-user`) is read
 *   before any network, so a warm start renders at once; then it pulls.
 * - Pulls are single-flight and coalesced, page while `more`, back off on
 *   failure (at once on `online` or visible), and poll every 60 s while
 *   visible. One tab holds the hint stream and passes pokes on.
 * - Edits are queued (`mutate`), shown at once through the replica's
 *   `pending`, sent in order by one tab at a time, and leave `pending`
 *   only together with the pull that shows them, so nothing flickers back.
 * - The server decides who owns the replica: another user, a new epoch, a
 *   reset or `persist: false` drops what is local; a 401 wipes it.
 * - IndexedDB is a best effort: if it is missing, fails, closes or fills
 *   up, the engine keeps running from memory (and reopens once).
 *
 * Parts: `engine-context.ts` (state), `engine-local.ts` (database,
 * pointer, ownership), `engine-pull.ts`, `engine-outbox.ts`,
 * `engine-bodies.ts`, `events-stream.ts`.
 */

export type {
  RefusalCode,
  SyncEvents,
  SyncSnapshot,
} from "./engine-context";

/** A `SyncMutation` without its id (the engine assigns it). */
export type SyncMutationInput = SyncMutation extends infer M
  ? M extends SyncMutation
    ? Omit<M, "id">
    : never
  : never;

export interface SyncEngine {
  /**
   * Reads local data, then starts syncing. Resolves (with `ready`) once
   * the snapshot is `loaded`. An engine starts once; after `stop()` or a
   * 401, create a new one.
   */
  start(): Promise<void>;
  /** Resolves when local data is in memory (or known to be absent). */
  readonly ready: Promise<void>;
  /** For `useSyncExternalStore`. */
  subscribe(listener: () => void): () => void;
  /** Changes identity only when something in it changed. */
  getSnapshot(): SyncSnapshot;
  /**
   * The server render's rows, shown before the first pull. Upserted under
   * the version guard (`applySeed`): never older than what is held, never
   * a chat the replica's cursor says is gone. Not persisted; the cursor
   * does not move. Safe before and after `start()`.
   */
  seed(chats: readonly SyncChat[]): void;
  /**
   * Queues an edit, shown at once, and returns its id. An edit that fails
   * validation is reported through `refused` (`invalid`) and not queued.
   */
  mutate(input: SyncMutationInput): string;
  /** A chat this tab created, shown until the server lists it. */
  addLocalChat(chat: SyncChat): void;
  removeLocalChat(id: string): void;
  /**
   * Overrides fields of a chat until its server row meets `until`
   * (`running`, `not-running`, `listed`) or `ttlMs` passes.
   */
  overlay(
    id: string,
    patch: ChatPatch,
    until: OverlayUntil,
    ttlMs: number,
  ): void;
  /** The body in memory, if any (synchronous, for a first render). */
  peekBody(id: string): ChatBody | undefined;
  /**
   * Memory, then IndexedDB, then the network (`refresh`: the network
   * only). A local copy may be stale (`isBodyStale`). `null`: the server
   * says the chat does not exist. Rejects when the network fails and
   * nothing local exists.
   */
  loadBody(
    id: string,
    options?: { refresh?: boolean },
  ): Promise<ChatBody | null>;
  /** Memory, then IndexedDB; never the network (undefined: none here). */
  loadLocalBody(id: string): Promise<ChatBody | undefined>;
  /** The body in memory is older than the chat's list row. */
  isBodyStale(id: string): boolean;
  /** Fetches a body in the background unless fresh or offline. */
  prefetchBody(id: string): void;
  /** Keeps a body this tab has (a finished turn): memory, then disk. */
  putBody(body: ChatBody): void;
  /** Refetches up to `max` stale bodies in memory, most recent first. */
  refreshStaleBodies(max: number): Promise<void>;
  /** Listens to an event; returns the unsubscribe. */
  on<E extends keyof SyncEvents>(event: E, callback: SyncEvents[E]): () => void;
  /** Pulls now (or once more after the running pull); `reason` is for logs. */
  requestPull(reason: string): Promise<void>;
  /** Stops timers, the stream and the channel; closes the database. */
  stop(): void;
  /** Stops and removes everything local (sign-out). */
  wipe(): Promise<void>;
}

function onTabMessage(ctx: EngineContext, message: TabMessage) {
  if (ctx.stopped) {
    return;
  }
  if (message.type === "poke") {
    void requestPull(ctx);
  } else if (message.type === "outbox") {
    // Pull first: the other tab's edits may be confirmed already, and
    // dropping them before their pull arrives would flicker them back.
    void requestPull(ctx).then(() => reloadPending(ctx));
  } else {
    // Wiped in another tab (signed out there).
    forgetEverything(ctx);
    ctx.emit("unauthorized");
  }
}

function listen(ctx: EngineContext) {
  const { deps } = ctx;
  ctx.channel = deps.createChannel(SYNC_CHANNEL);
  if (ctx.channel) {
    ctx.cleanups.push(
      ctx.channel.listen((message) => onTabMessage(ctx, message)),
    );
  }
  ctx.cleanups.push(
    deps.onOnline(() => {
      ctx.clearTimer("pull-retry");
      ctx.clearTimer("flush-retry");
      void requestPull(ctx);
      void flush(ctx);
      ctx.stream?.wake();
    }),
    deps.onVisible(() => {
      void requestPull(ctx);
      ctx.stream?.wake();
      if (sendable(ctx).length > 0) {
        void flush(ctx);
      }
    }),
  );
  const openStream = () => {
    ctx.stream = startEventsStream({
      deps,
      onPoke: () => {
        ctx.channel?.postMessage({ type: "poke" });
        void requestPull(ctx);
      },
      onEnded: () => void requestPull(ctx),
      onUnauthorized: () => void handleUnauthorized(ctx),
    });
  };
  if (deps.eventsDelayMs > 0) {
    ctx.setTimer("events-start", deps.eventsDelayMs, openStream);
  } else {
    openStream();
  }
}

export function createSyncEngine(options: SyncEngineDeps = {}): SyncEngine {
  const ctx = new EngineContext(resolveDeps(options));
  let resolveReady: () => void = () => undefined;
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });

  async function start() {
    try {
      await loadLocal(ctx);
    } catch (error) {
      log.error("sync: reading local data failed", error);
    }
    ctx.loaded = true;
    ctx.notify();
    resolveReady();
    if (ctx.stopped) {
      return;
    }
    listen(ctx);
    schedulePoll(ctx);
    await requestPull(ctx);
    if (sendable(ctx).length > 0) {
      void flush(ctx);
    }
  }

  function stop() {
    ctx.halt();
    for (const cleanup of ctx.cleanups.splice(0)) {
      cleanup();
    }
    ctx.channel?.close();
    ctx.channel = undefined;
    closeWhenIdle(ctx);
  }

  return {
    ready,
    start() {
      if (!ctx.started) {
        ctx.started = true;
        void start();
      }
      return ready;
    },
    subscribe(listener) {
      ctx.listeners.add(listener);
      return () => {
        ctx.listeners.delete(listener);
      };
    },
    getSnapshot: () => ctx.snapshot,
    seed(chats) {
      if (ctx.stopped) {
        return;
      }
      ctx.replica = applySeed(ctx.replica, chats, ctx.deps.now());
      ctx.loaded = true;
      ctx.notify();
    },
    mutate(input) {
      const mutation = { ...input, id: ctx.deps.randomUUID() } as SyncMutation;
      if (!syncMutationSchema.safeParse(mutation).success) {
        ctx.emit("refused", mutation, "invalid");
        return mutation.id;
      }
      if (ctx.stopped) {
        return mutation.id;
      }
      ctx.queue.set(mutation.id, {
        key: null,
        failures: 0,
        confirmedSeq: null,
      });
      ctx.replica = addPending(ctx.replica, mutation);
      ctx.notify();
      void enqueue(ctx, mutation).then(() => flush(ctx));
      return mutation.id;
    },
    addLocalChat(chat) {
      ctx.replica = addLocal(ctx.replica, chat);
      ctx.notify();
    },
    removeLocalChat(id) {
      ctx.replica = removeLocal(ctx.replica, id);
      ctx.notify();
    },
    overlay(id, patch, until, ttlMs) {
      const now = ctx.deps.now();
      ctx.replica = setOverlay(ctx.replica, id, patch, until, now + ttlMs, now);
      ctx.notify();
    },
    peekBody: (id) => ctx.bodies.get(id),
    loadBody: (id, { refresh = false } = {}) => loadBody(ctx, id, refresh),
    loadLocalBody: (id) => loadLocalBody(ctx, id),
    isBodyStale: (id) => bodyIsStale(ctx, id),
    prefetchBody: (id) => prefetch(ctx, id),
    putBody: (body) => keepBody(ctx, body),
    refreshStaleBodies: (max) => refreshStale(ctx, max),
    on(event, callback) {
      ctx.events[event].add(callback);
      return () => {
        ctx.events[event].delete(callback);
      };
    },
    requestPull: () => requestPull(ctx),
    stop,
    async wipe() {
      stop();
      forgetEverything(ctx);
      await ctx.deps.wipe().catch(() => undefined);
    },
  };
}
