import {
  deleteLocalDb,
  type LocalDb,
  type LocalDbOptions,
  openLocalDb,
} from "./local-db";
import { openTabChannel, SYNC_CHANNEL, type TabChannel } from "./tab-channel";
import { wipeLocalData } from "./wipe";

/*
 * What the sync engine needs from the browser, injectable so tests drive
 * it with fakes (a scripted server, a clock, two "tabs" sharing a channel,
 * locks and a database). `resolveDeps` fills the rest from the browser.
 */

/** The part of `navigator.locks` the engine uses. */
export interface LockManagerLike {
  request<T>(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T>;
}

export type TimerHandle = unknown;

export interface SyncEngineDeps {
  fetch?: typeof fetch;
  now?: () => number;
  setTimeout?: (callback: () => void, ms: number) => TimerHandle;
  clearTimeout?: (handle: TimerHandle) => void;
  /** In [0, 1): backoff jitter. */
  random?: () => number;
  randomUUID?: () => string;
  /** The IndexedDB factory the default `openDb`, `deleteDb` and wipe use. */
  indexedDB?: IDBFactory;
  openDb?: (userId: string, options: LocalDbOptions) => Promise<LocalDb | null>;
  deleteDb?: (userId: string) => Promise<void>;
  /** Removes everything local (default: `wipeLocalData`). */
  wipe?: () => Promise<void>;
  /** `null`: no Web Locks (every tab leads; flushes are per tab). */
  locks?: LockManagerLike | null;
  /** Returns undefined where there is no BroadcastChannel. */
  createChannel?: (name: string) => TabChannel | undefined;
  /** `null`: no localStorage. */
  storage?: Storage | null;
  isOnline?: () => boolean;
  isVisible?: () => boolean;
  /** Calls back when the tab becomes visible; returns an unsubscribe. */
  onVisible?: (callback: () => void) => () => void;
  /** Calls back when the browser comes online; returns an unsubscribe. */
  onOnline?: (callback: () => void) => () => void;
  /**
   * Milliseconds after start before the hint stream opens (default 0). The
   * page loads its own data first, and a stream held open from the first
   * moment would keep the page's network busy while it loads.
   */
  eventsDelayMs?: number;
}

export type ResolvedDeps = Required<Omit<SyncEngineDeps, "indexedDB">>;

function browserStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function browserLocks(): LockManagerLike | null {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) {
    return null;
  }
  return {
    request: (name, options, callback) =>
      locks.request(name, options, callback),
  };
}

function onDocumentVisible(callback: () => void): () => void {
  if (typeof document === "undefined") {
    return () => undefined;
  }
  const listener = () => {
    if (document.visibilityState === "visible") {
      callback();
    }
  };
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

function onWindowOnline(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  window.addEventListener("online", callback);
  return () => window.removeEventListener("online", callback);
}

function isOnlineNow(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

function isVisibleNow(): boolean {
  return (
    typeof document === "undefined" || document.visibilityState !== "hidden"
  );
}

/** Time, randomness and the network. */
function resolveRuntime(deps: SyncEngineDeps) {
  return {
    fetch: deps.fetch ?? ((input, init) => globalThis.fetch(input, init)),
    now: deps.now ?? Date.now,
    setTimeout:
      deps.setTimeout ??
      ((callback, ms) => globalThis.setTimeout(callback, ms)),
    clearTimeout:
      deps.clearTimeout ??
      ((handle) =>
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)),
    random: deps.random ?? Math.random,
    randomUUID: deps.randomUUID ?? (() => crypto.randomUUID()),
    isOnline: deps.isOnline ?? isOnlineNow,
    eventsDelayMs: deps.eventsDelayMs ?? 0,
    isVisible: deps.isVisible ?? isVisibleNow,
    onVisible: deps.onVisible ?? onDocumentVisible,
    onOnline: deps.onOnline ?? onWindowOnline,
  } satisfies Partial<ResolvedDeps>;
}

/** Storage, other tabs and locks. */
function resolveStorage(deps: SyncEngineDeps) {
  const storage = deps.storage === undefined ? browserStorage() : deps.storage;
  const factory = deps.indexedDB;
  const createChannel = deps.createChannel ?? openTabChannel;
  const wipe = async () => {
    const channel = createChannel(SYNC_CHANNEL);
    await wipeLocalData({ factory, storage, channel });
    channel?.close();
  };
  return {
    openDb:
      deps.openDb ??
      ((userId, options) =>
        openLocalDb(userId, { ...options, factory, storage })),
    deleteDb:
      deps.deleteDb ??
      ((userId) => deleteLocalDb(userId, { factory, storage })),
    wipe: deps.wipe ?? wipe,
    locks: deps.locks === undefined ? browserLocks() : deps.locks,
    createChannel,
    storage,
  } satisfies Partial<ResolvedDeps>;
}

export function resolveDeps(deps: SyncEngineDeps): ResolvedDeps {
  return { ...resolveRuntime(deps), ...resolveStorage(deps) };
}

/** Exponential, jittered, capped at 30 s; `attempt` starts at 0. */
export function backoffMs(attempt: number, random: () => number): number {
  const base = Math.min(30_000, 1000 * 2 ** attempt);
  return Math.round(base * (0.5 + random() * 0.5));
}
