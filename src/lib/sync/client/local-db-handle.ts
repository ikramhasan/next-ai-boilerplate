import type { ChatBody, SyncChat } from "@/lib/sync/protocol";
import type {
  LocalDb,
  LocalDbOptions,
  OutboxEntry,
  PullDelta,
  QueuedMutation,
} from "./local-db";

/*
 * The open database's operations (`LocalDb`), split from `local-db.ts`
 * (opening, upgrading, deleting). Each runs in one transaction that awaits
 * nothing but IndexedDB requests, so it cannot commit half-way.
 */

export const META = "meta";
export const CHATS = "chats";
export const BODIES = "bodies";
/** Each body's size and last use, so eviction never reads the bodies. */
export const BODY_META = "bodyMeta";
export const OUTBOX = "outbox";

interface StoredBody {
  id: string;
  contentVersion: number;
  body: ChatBody;
}

interface BodyMeta {
  id: string;
  size: number;
  accessedAt: number;
}

const MAX_STORED_BODIES = 200;
const MAX_STORED_BODY_BYTES = 100 * 1024 * 1024;

/**
 * What a pull does to what is stored: `replace` (a reset, or a new epoch
 * from a listing that starts at zero), `write` (it continues the stored
 * cursor), `skipped` (already there) or `gap` (it starts after it).
 */
function planPull(
  stored: { cursor: number | null; epoch: string | null },
  delta: PullDelta,
): "replace" | "write" | "skipped" | "gap" {
  if (delta.reset) {
    return "replace";
  }
  if (stored.cursor === null || stored.epoch !== delta.epoch) {
    return delta.since > 0 ? "gap" : "replace";
  }
  if (stored.cursor >= delta.cursor) {
    return "skipped";
  }
  return stored.cursor < delta.since ? "gap" : "write";
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "QuotaExceededError" ||
      // Firefox before it adopted the standard name.
      error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}

export function createHandle(
  userId: string,
  db: IDBDatabase,
  options: LocalDbOptions,
): LocalDb {
  const now = options.now ?? Date.now;
  db.onversionchange = () => {
    db.close();
    options.onVersionChange?.();
  };
  db.onclose = () => options.onClose?.();

  function transact<T>(
    stores: string[],
    mode: IDBTransactionMode,
    body: (tx: IDBTransaction) => Promise<T>,
    durability?: "strict",
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = db.transaction(
          stores,
          mode,
          durability ? { durability } : undefined,
        );
      } catch (error) {
        reject(error);
        return;
      }
      const result = body(tx);
      // A body that fails aborts everything it wrote.
      result.catch(() => {
        try {
          tx.abort();
        } catch {
          // Already finished.
        }
      });
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => {
        const error = tx.error;
        if (error && isQuotaError(error)) {
          options.onQuotaExceeded?.();
        }
        result.then(
          () => reject(error ?? new DOMException("Aborted", "AbortError")),
          reject,
        );
      };
    });
  }

  async function readMeta(tx: IDBTransaction) {
    const meta = tx.objectStore(META);
    const [cursor, epoch] = await Promise.all([
      request<unknown>(meta.get("cursor")),
      request<unknown>(meta.get("epoch")),
    ]);
    return {
      cursor: typeof cursor === "number" ? cursor : null,
      epoch: typeof epoch === "string" ? epoch : null,
    };
  }

  function writeMeta(tx: IDBTransaction, cursor: number, epoch: string) {
    const meta = tx.objectStore(META);
    meta.put(cursor, "cursor");
    meta.put(epoch, "epoch");
  }

  function clearCache(tx: IDBTransaction, bodies: boolean) {
    tx.objectStore(CHATS).clear();
    if (bodies) {
      tx.objectStore(BODIES).clear();
      tx.objectStore(BODY_META).clear();
    }
  }

  return {
    userId,

    loadAll() {
      return transact([META, CHATS, OUTBOX], "readonly", async (tx) => {
        const outbox = tx.objectStore(OUTBOX);
        const [meta, chats, keys, values] = await Promise.all([
          readMeta(tx),
          request(tx.objectStore(CHATS).getAll() as IDBRequest<SyncChat[]>),
          request(outbox.getAllKeys()),
          request(outbox.getAll() as IDBRequest<QueuedMutation[]>),
        ]);
        return {
          cursor: meta.cursor ?? 0,
          epoch: meta.epoch,
          chats,
          outbox: toEntries(keys, values),
        };
      });
    },

    persistPull(delta) {
      return transact(
        [META, CHATS, BODIES, BODY_META],
        "readwrite",
        async (tx) => {
          const plan = planPull(await readMeta(tx), delta);
          if (plan !== "write" && plan !== "replace") {
            return plan;
          }
          if (plan === "replace") {
            clearCache(tx, true);
          }
          const chats = tx.objectStore(CHATS);
          for (const row of delta.chats) {
            chats.put(row);
          }
          for (const id of delta.deleted) {
            chats.delete(id);
            tx.objectStore(BODIES).delete(id);
            tx.objectStore(BODY_META).delete(id);
          }
          writeMeta(tx, delta.cursor, delta.epoch);
          return "applied";
        },
      );
    },

    rewriteAll(snapshot) {
      return transact(
        [META, CHATS, BODIES, BODY_META],
        "readwrite",
        async (tx) => {
          const stored = await readMeta(tx);
          const sameEpoch = stored.epoch === snapshot.epoch;
          if (
            sameEpoch &&
            stored.cursor !== null &&
            stored.cursor >= snapshot.cursor
          ) {
            // Another tab wrote a newer state: keep it.
            return false;
          }
          clearCache(tx, !sameEpoch);
          const chats = tx.objectStore(CHATS);
          for (const row of snapshot.chats) {
            chats.put(row);
          }
          if (snapshot.epoch !== null) {
            writeMeta(tx, snapshot.cursor, snapshot.epoch);
          }
          return true;
        },
      );
    },

    getBody(id) {
      return transact([BODIES, BODY_META], "readwrite", async (tx) => {
        const [stored, meta] = await Promise.all([
          request(
            tx.objectStore(BODIES).get(id) as IDBRequest<
              StoredBody | undefined
            >,
          ),
          request(
            tx.objectStore(BODY_META).get(id) as IDBRequest<
              BodyMeta | undefined
            >,
          ),
        ]);
        if (!stored) {
          return undefined;
        }
        tx.objectStore(BODY_META).put({
          id,
          size: meta?.size ?? 0,
          accessedAt: now(),
        } satisfies BodyMeta);
        return stored.body;
      });
    },

    putBody(body) {
      const id = body.chat.id;
      const size = JSON.stringify(body).length;
      return transact([BODIES, BODY_META], "readwrite", async (tx) => {
        const stored = await request(
          tx.objectStore(BODIES).get(id) as IDBRequest<StoredBody | undefined>,
        );
        if (stored && stored.contentVersion > body.chat.contentVersion) {
          return false;
        }
        tx.objectStore(BODIES).put({
          id,
          contentVersion: body.chat.contentVersion,
          body,
        } satisfies StoredBody);
        tx.objectStore(BODY_META).put({
          id,
          size,
          accessedAt: now(),
        } satisfies BodyMeta);
        return true;
      });
    },

    deleteBody(id) {
      return transact([BODIES, BODY_META], "readwrite", async (tx) => {
        tx.objectStore(BODIES).delete(id);
        tx.objectStore(BODY_META).delete(id);
      });
    },

    evictBodies(limits = {}) {
      const maxCount = limits.maxCount ?? MAX_STORED_BODIES;
      const maxBytes = limits.maxBytes ?? MAX_STORED_BODY_BYTES;
      const protect = new Set(limits.protect ?? []);
      return transact([BODIES, BODY_META], "readwrite", async (tx) => {
        const metas = await request(
          tx.objectStore(BODY_META).getAll() as IDBRequest<BodyMeta[]>,
        );
        let count = metas.length;
        let bytes = metas.reduce((sum, meta) => sum + meta.size, 0);
        let evicted = 0;
        metas.sort((a, b) => a.accessedAt - b.accessedAt);
        for (const meta of metas) {
          if (count <= maxCount && bytes <= maxBytes) {
            break;
          }
          if (protect.has(meta.id)) {
            continue;
          }
          tx.objectStore(BODIES).delete(meta.id);
          tx.objectStore(BODY_META).delete(meta.id);
          count -= 1;
          bytes -= meta.size;
          evicted += 1;
        }
        return evicted;
      });
    },

    countBodies() {
      return transact([BODY_META], "readonly", (tx) =>
        request(tx.objectStore(BODY_META).count()),
      );
    },

    enqueue(mutation) {
      return transact(
        [OUTBOX],
        "readwrite",
        async (tx) => {
          const key = await request(
            tx.objectStore(OUTBOX).add({
              mutation,
              failures: 0,
            } satisfies QueuedMutation),
          );
          return Number(key);
        },
        "strict",
      );
    },

    peek(n) {
      return transact([OUTBOX], "readonly", async (tx) => {
        const outbox = tx.objectStore(OUTBOX);
        const [keys, values] = await Promise.all([
          request(outbox.getAllKeys(null, n)),
          request(outbox.getAll(null, n) as IDBRequest<QueuedMutation[]>),
        ]);
        return toEntries(keys, values);
      });
    },

    remove(keys) {
      return transact(
        [OUTBOX],
        "readwrite",
        async (tx) => {
          for (const key of keys) {
            tx.objectStore(OUTBOX).delete(key);
          }
        },
        "strict",
      );
    },

    update(key, value) {
      return transact(
        [OUTBOX],
        "readwrite",
        async (tx) => {
          // Only an entry still queued: another tab may have sent it.
          const existing = await request(tx.objectStore(OUTBOX).get(key));
          if (existing !== undefined) {
            tx.objectStore(OUTBOX).put(value, key);
          }
        },
        "strict",
      );
    },

    count() {
      return transact([OUTBOX], "readonly", (tx) =>
        request(tx.objectStore(OUTBOX).count()),
      );
    },

    close() {
      db.close();
    },
  };
}

function toEntries(
  keys: readonly IDBValidKey[],
  values: readonly QueuedMutation[],
): OutboxEntry[] {
  return values.map((value, index) => ({
    ...value,
    key: Number(keys[index]),
  }));
}
