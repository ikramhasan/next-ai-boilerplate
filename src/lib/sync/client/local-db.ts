import type { ChatBody, SyncChat, SyncMutation } from "@/lib/sync/protocol";
import {
  BODIES,
  BODY_META,
  CHATS,
  createHandle,
  META,
  OUTBOX,
} from "./local-db-handle";

/*
 * The replica on disk: one IndexedDB database per user (`replica-<id>`).
 * Everything in it is a cache of Postgres except the outbox (edits made
 * offline), so an upgrade never migrates: it drops every store but the
 * outbox and the next pull fills them again.
 *
 * Raw IndexedDB with a small promise wrapper. Inside a transaction only
 * IndexedDB requests are awaited: awaiting anything else lets the
 * transaction commit under us.
 *
 * Opening never throws: no IndexedDB, a refusal (private mode, a newer
 * version open elsewhere) or an open that hangs (Safari) all resolve
 * `null`, and the app runs from memory.
 */

/** The IndexedDB version: bump to drop every cached store (not the outbox). */
const LOCAL_SCHEMA_VERSION = 1;

const DB_PREFIX = "replica-";
/** The users with a database here (`indexedDB.databases()` is not universal). */
const INDEX_KEY = "replica-users";
const OPEN_TIMEOUT_MS = 3000;

export interface QueuedMutation {
  mutation: SyncMutation;
  /** Server errors (5xx) this mutation has met so far. */
  failures: number;
}

export interface OutboxEntry extends QueuedMutation {
  key: number;
}

export interface PullDelta {
  since: number;
  cursor: number;
  epoch: string;
  reset: boolean;
  chats: readonly SyncChat[];
  deleted: readonly string[];
}

export interface LocalSnapshot {
  cursor: number;
  epoch: string | null;
  chats: readonly SyncChat[];
}

export interface LocalContents extends LocalSnapshot {
  outbox: OutboxEntry[];
}

export interface EvictLimits {
  maxCount?: number;
  maxBytes?: number;
  /** Ids never evicted (bodies in use). */
  protect?: Iterable<string>;
}

export interface LocalDbOptions {
  /** Another tab opened a newer version: this connection was closed. */
  onVersionChange?: () => void;
  /** The browser closed the connection (storage cleared, disk error). */
  onClose?: () => void;
  /** A write hit the storage quota. */
  onQuotaExceeded?: () => void;
  factory?: IDBFactory;
  storage?: Storage | null;
  timeoutMs?: number;
  now?: () => number;
  /** Defaults to `LOCAL_SCHEMA_VERSION` (tests open older ones). */
  schemaVersion?: number;
}

export interface LocalDb {
  readonly userId: string;
  /** Meta, chats and the outbox, in one read. */
  loadAll(): Promise<LocalContents>;
  /**
   * Writes a pull. `skipped`: the database is already at or past it.
   * `gap`: it starts after what is stored (nothing written; the caller
   * writes its whole state with `rewriteAll`).
   */
  persistPull(delta: PullDelta): Promise<"applied" | "skipped" | "gap">;
  /** Replaces every chat; false when the database is already newer. */
  rewriteAll(snapshot: LocalSnapshot): Promise<boolean>;
  /** A cached body (and marks it used). */
  getBody(id: string): Promise<ChatBody | undefined>;
  /** Stores a body unless a newer one is stored; true when written. */
  putBody(body: ChatBody): Promise<boolean>;
  deleteBody(id: string): Promise<void>;
  /** Evicts least recently used bodies past the limits; returns how many. */
  evictBodies(limits?: EvictLimits): Promise<number>;
  /** How many bodies are stored. */
  countBodies(): Promise<number>;
  enqueue(mutation: SyncMutation): Promise<number>;
  /** The oldest `n` queued mutations (all when `n` is omitted). */
  peek(n?: number): Promise<OutboxEntry[]>;
  remove(keys: readonly number[]): Promise<void>;
  update(key: number, value: QueuedMutation): Promise<void>;
  count(): Promise<number>;
  close(): void;
}

function localDbName(userId: string): string {
  return `${DB_PREFIX}${userId}`;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The users with a database on this device, from the index key. */
export function listLocalDbUserIds(
  storage: Storage | null = defaultStorage(),
): string[] {
  try {
    const raw = storage?.getItem(INDEX_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

function writeIndex(storage: Storage | null, ids: string[]) {
  try {
    if (ids.length > 0) {
      storage?.setItem(INDEX_KEY, JSON.stringify(ids));
    } else {
      storage?.removeItem(INDEX_KEY);
    }
  } catch {
    // Storage full or unavailable: the wipe falls back to the pointer.
  }
}

/** Removes the index key itself (the wipe). */
export function clearLocalDbIndex(storage: Storage | null = defaultStorage()) {
  writeIndex(storage, []);
}
function upgrade(db: IDBDatabase) {
  // A cache is never migrated: drop it and let the next pull refill it.
  // The outbox holds edits the server has not seen, so it stays.
  for (const name of Array.from(db.objectStoreNames)) {
    if (name !== OUTBOX) {
      db.deleteObjectStore(name);
    }
  }
  db.createObjectStore(META);
  db.createObjectStore(CHATS, { keyPath: "id" });
  db.createObjectStore(BODIES, { keyPath: "id" });
  db.createObjectStore(BODY_META, { keyPath: "id" });
  if (!db.objectStoreNames.contains(OUTBOX)) {
    db.createObjectStore(OUTBOX, { autoIncrement: true });
  }
}

/**
 * Opens (creating or upgrading) the user's database. Resolves `null` when
 * IndexedDB is missing, refuses, or does not answer within 3 s.
 */
export function openLocalDb(
  userId: string,
  options: LocalDbOptions = {},
): Promise<LocalDb | null> {
  let factory: IDBFactory | undefined;
  try {
    factory = options.factory ?? globalThis.indexedDB;
  } catch {
    factory = undefined;
  }
  if (!factory) {
    return Promise.resolve(null);
  }
  const idb = factory;
  const storage =
    options.storage === undefined ? defaultStorage() : options.storage;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) {
        // Answered after the timeout: nobody is waiting for it.
        db?.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (!db) {
        resolve(null);
        return;
      }
      const ids = listLocalDbUserIds(storage);
      if (!ids.includes(userId)) {
        writeIndex(storage, [...ids, userId]);
      }
      resolve(createHandle(userId, db, options));
    };
    const timer = setTimeout(
      () => finish(null),
      options.timeoutMs ?? OPEN_TIMEOUT_MS,
    );
    try {
      const req = idb.open(
        localDbName(userId),
        options.schemaVersion ?? LOCAL_SCHEMA_VERSION,
      );
      req.onupgradeneeded = () => upgrade(req.result);
      req.onsuccess = () => finish(req.result);
      req.onerror = (event) => {
        event.preventDefault();
        finish(null);
      };
      // Blocked: an older connection elsewhere has not closed yet. The
      // timer decides; `onversionchange` there should close it first.
    } catch {
      finish(null);
    }
  });
}

/** Deletes a user's database and its index entry. Never throws. */
export function deleteLocalDb(
  userId: string,
  options: { factory?: IDBFactory; storage?: Storage | null } = {},
): Promise<void> {
  const storage =
    options.storage === undefined ? defaultStorage() : options.storage;
  writeIndex(
    storage,
    listLocalDbUserIds(storage).filter((id) => id !== userId),
  );
  let factory: IDBFactory | undefined;
  try {
    factory = options.factory ?? globalThis.indexedDB;
  } catch {
    factory = undefined;
  }
  if (!factory) {
    return Promise.resolve();
  }
  const idb = factory;
  return new Promise((resolve) => {
    // A blocked delete completes once other tabs close their connections
    // (they do on `versionchange`); nobody needs to wait for that.
    const timer = setTimeout(resolve, OPEN_TIMEOUT_MS);
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    try {
      const req = idb.deleteDatabase(localDbName(userId));
      req.onsuccess = done;
      req.onerror = done;
    } catch {
      done();
    }
  });
}
