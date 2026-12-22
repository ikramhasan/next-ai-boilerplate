import { aboutNobody, log } from "@/lib/log";
import "server-only";
import { Client } from "pg";
import { env } from "@/env";

/*
 * One process-wide `LISTEN user_sync` for every open event stream
 * (`/api/sync/events`). The triggers notify with the user id only
 * (`drizzle/0025_sync-triggers.sql`); a notification pokes that user's
 * streams, which tell their browsers to pull. A poke decides nothing: a
 * stream poked for no reason costs one empty pull.
 *
 * A dedicated connection, not one of the pool's: LISTEN belongs to the
 * session, and a pooled client goes back to the pool. Created with the
 * first subscriber and kept when the last one leaves (streams come and go
 * all the time). After every (re)connect every subscriber is poked, since
 * notifications sent while it was down are lost.
 */

const CHANNEL = "user_sync";
const MAX_BACKOFF_MS = 30_000;
/**
 * Open streams one user may hold (one per browser is the norm: a tab
 * elected leader holds it). The oldest is ended when another opens, so
 * nobody can pile up connections on the server.
 */
const MAX_STREAMS_PER_USER = 8;

interface Subscriber {
  poke: () => void;
  close?: () => void;
}

interface Hub {
  subscribers: Map<string, Set<Subscriber>>;
  client: Client | null;
  timer: ReturnType<typeof setTimeout> | null;
  failures: number;
  closed: boolean;
}

// Dev hot reloads re-evaluate this module: keep one hub per process.
const globalForSync = globalThis as typeof globalThis & {
  __appSyncHub?: Hub;
};

function call(callback: (() => void) | undefined) {
  try {
    callback?.();
  } catch (error) {
    log.error("[sync] subscriber failed", error);
  }
}

function pokeAll(hub: Hub) {
  for (const set of hub.subscribers.values()) {
    for (const subscriber of set) {
      call(subscriber.poke);
    }
  }
}

function backoffMs(failures: number): number {
  const base = Math.min(500 * 2 ** failures, MAX_BACKOFF_MS);
  return base * (0.8 + Math.random() * 0.4);
}

function scheduleReconnect(hub: Hub) {
  if (hub.closed || hub.timer) {
    return;
  }
  hub.failures += 1;
  hub.timer = setTimeout(() => {
    hub.timer = null;
    connect(hub);
  }, backoffMs(hub.failures));
  hub.timer.unref?.();
}

/** Drop the connection (if it is still the current one) and try again. */
function lost(hub: Hub, client: Client, error?: unknown) {
  if (hub.client !== client) {
    return;
  }
  hub.client = null;
  if (error && !hub.closed) {
    log.error("[sync] listener connection lost", error, aboutNobody());
  }
  client.end().catch(() => undefined);
  scheduleReconnect(hub);
}

function connect(hub: Hub) {
  if (hub.closed || hub.client) {
    return;
  }
  const client = new Client({
    connectionString: env.DATABASE_URL,
    application_name: "next-ai-boilerplate-sync",
  });
  hub.client = client;
  client.on("notification", (message) => {
    if (message.channel !== CHANNEL || !message.payload) {
      return;
    }
    for (const subscriber of hub.subscribers.get(message.payload) ?? []) {
      call(subscriber.poke);
    }
  });
  client.on("error", (error) => lost(hub, client, error));
  client.on("end", () => lost(hub, client));
  client
    .connect()
    .then(() => client.query(`LISTEN ${CHANNEL}`))
    .then(() => {
      if (hub.client !== client) {
        return;
      }
      hub.failures = 0;
      // Anything sent while we were not listening is lost: everyone pulls.
      pokeAll(hub);
    })
    .catch((error: unknown) => lost(hub, client, error));
}

function hub(): Hub {
  let current = globalForSync.__appSyncHub;
  if (!current) {
    current = {
      subscribers: new Map(),
      client: null,
      timer: null,
      failures: 0,
      closed: false,
    };
    globalForSync.__appSyncHub = current;
  }
  return current;
}

/**
 * Call `onPoke` whenever the user's synced rows may have changed, and
 * `onClose` when the server shuts down. Returns the unsubscribe.
 */
export function subscribe(
  userId: string,
  onPoke: () => void,
  onClose?: () => void,
): () => void {
  const current = hub();
  const subscriber: Subscriber = { poke: onPoke, close: onClose };
  let set = current.subscribers.get(userId);
  if (!set) {
    set = new Set();
    current.subscribers.set(userId, set);
  }
  if (set.size >= MAX_STREAMS_PER_USER) {
    // Sets keep insertion order: the first is the oldest.
    const [oldest] = set;
    if (oldest) {
      set.delete(oldest);
      call(oldest.close);
    }
  }
  set.add(subscriber);
  connect(current);
  return () => {
    const own = current.subscribers.get(userId);
    own?.delete(subscriber);
    if (own?.size === 0) {
      current.subscribers.delete(userId);
    }
  };
}

/**
 * Shutdown: end every open event stream (their browsers reconnect to the
 * next server) and the listening connection.
 */
export async function closeSyncListener(): Promise<void> {
  const current = globalForSync.__appSyncHub;
  if (!current) {
    return;
  }
  current.closed = true;
  if (current.timer) {
    clearTimeout(current.timer);
    current.timer = null;
  }
  const subscribers = [...current.subscribers.values()].flatMap((set) => [
    ...set,
  ]);
  current.subscribers.clear();
  for (const subscriber of subscribers) {
    call(subscriber.close);
  }
  const client = current.client;
  current.client = null;
  globalForSync.__appSyncHub = undefined;
  await client?.end();
}
