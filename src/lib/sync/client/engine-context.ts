import { log } from "@/lib/log";
import type {
  ChatBody,
  MutationRefusal,
  SyncChat,
  SyncMutation,
} from "@/lib/sync/protocol";
import { BodyCache } from "./body-cache";
import type { ResolvedDeps, TimerHandle } from "./engine-deps";
import type { EventsStream } from "./events-stream";
import type { LocalDb } from "./local-db";
import {
  createReplica,
  expireOverlays,
  nextOverlayExpiry,
  type ReplicaState,
} from "./replica";
import { viewOf } from "./replica-view";
import type { TabChannel } from "./tab-channel";

/*
 * One engine's state, shared by its parts (`engine-local.ts`,
 * `engine-pull.ts`, `engine-outbox.ts`, `engine-bodies.ts`). Lives in the
 * instance, never in a module: a server render must never share it.
 */

export type RefusalCode = MutationRefusal | "failed";

export interface SyncSnapshot {
  /** Local data (database, seed) is in memory, or known to be absent. */
  loaded: boolean;
  /** A pull reached the server's head in this session. */
  synced: boolean;
  /** Every chat, archived included, with this tab's edits applied. */
  chats: readonly SyncChat[];
  userId: string | null;
  /** Edits not confirmed yet. */
  pending: number;
  /** The last sync request could not reach the server. */
  offline: boolean;
}

export interface SyncEvents {
  /** A sync request got a 401; local data was wiped. Sign in again. */
  unauthorized: () => void;
  /** A pull raised this chat's `contentVersion`: its body is stale. */
  "content-changed": (chatId: string) => void;
  /** A pull deleted this chat (its body is gone too). */
  "chat-deleted": (chatId: string) => void;
  /** A chat's run ended (refresh credits). */
  "run-ended": (chatId: string) => void;
  /** Someone else signed in here: nothing on screen is theirs. */
  "owner-changed": () => void;
  /** The server speaks a newer protocol: reload the page. */
  "upgrade-required": () => void;
  /** An edit was dropped: the list shows the server's value again. */
  refused: (mutation: SyncMutation, code: RefusalCode) => void;
}

export interface QueueMeta {
  /** Outbox key; null until stored (always, without a database). */
  key: number | null;
  /** Server errors (5xx) met so far. */
  failures: number;
  /**
   * Set once confirmed: the edit stays in `pending` until a pull requested
   * after this sequence number reaches the head (it then shows the edit).
   */
  confirmedSeq: number | null;
}

type Listeners = { [E in keyof SyncEvents]: Set<SyncEvents[E]> };

export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

export class EngineContext {
  replica: ReplicaState = createReplica();
  view: readonly SyncChat[] = [];
  snapshot: SyncSnapshot = {
    loaded: false,
    synced: false,
    chats: this.view,
    userId: null,
    pending: 0,
    offline: false,
  };
  loaded = false;
  synced = false;
  offline = false;
  userId: string | null = null;
  /** The server's `persist` switch, as last pulled. */
  persist = true;
  started = false;
  /** Stopped, or halted (a 401, wiped elsewhere, a newer protocol). */
  stopped = false;
  /** A pull this session named the replica's user: its queue may be sent. */
  ownerConfirmed = false;
  /** Bumped when memory is dropped: answers to older requests are ignored. */
  generation = 0;
  /** Numbers every pull and push request, in order. */
  requestSeq = 0;

  db: LocalDb | null = null;
  dbOpening: Promise<LocalDb | null> | null = null;
  /** Failed opens and lost connections: at two, stay in memory. */
  dbFailures = 0;
  /** Database writes, one after another. */
  persistChain: Promise<unknown> = Promise.resolve();

  readonly queue = new Map<string, QueueMeta>();
  readonly bodies = new BodyCache();
  readonly bodyFetches = new Map<string, Promise<ChatBody | null>>();

  pulling: Promise<void> | null = null;
  pullAgain = false;
  pullAttempt = 0;
  flushing = false;
  flushAgain = false;
  flushAttempt = 0;
  serverFailureStreak = 0;

  channel: TabChannel | undefined;
  stream: EventsStream | null = null;
  readonly cleanups: (() => void)[] = [];

  private readonly timers = new Map<string, TimerHandle>();
  readonly listeners = new Set<() => void>();
  readonly events: Listeners = {
    unauthorized: new Set(),
    "content-changed": new Set(),
    "chat-deleted": new Set(),
    "run-ended": new Set(),
    "owner-changed": new Set(),
    "upgrade-required": new Set(),
    refused: new Set(),
  };

  constructor(readonly deps: ResolvedDeps) {}

  emit<E extends keyof SyncEvents>(
    event: E,
    ...args: Parameters<SyncEvents[E]>
  ) {
    for (const callback of this.events[event]) {
      try {
        (callback as (...values: Parameters<SyncEvents[E]>) => void)(...args);
      } catch (error) {
        log.error("sync: an event listener failed", error);
      }
    }
  }

  /** Recomputes the view; a new snapshot (and listeners) only on change. */
  notify() {
    this.view = viewOf(this.replica, this.deps.now(), this.view);
    const next: SyncSnapshot = {
      loaded: this.loaded,
      synced: this.synced,
      chats: this.view,
      userId: this.userId,
      pending: this.replica.pending.length,
      offline: this.offline,
    };
    const current = this.snapshot;
    const changed = (Object.keys(next) as (keyof SyncSnapshot)[]).some(
      (key) => next[key] !== current[key],
    );
    if (changed) {
      this.snapshot = next;
      for (const listener of this.listeners) {
        listener();
      }
    }
    this.scheduleOverlayExpiry();
  }

  setOffline(value: boolean) {
    if (this.offline !== value) {
      this.offline = value;
      this.notify();
    }
  }

  setTimer(name: string, ms: number, run: () => void) {
    this.clearTimer(name);
    if (this.stopped) {
      return;
    }
    this.timers.set(
      name,
      this.deps.setTimeout(() => {
        this.timers.delete(name);
        run();
      }, ms),
    );
  }

  clearTimer(name: string) {
    const handle = this.timers.get(name);
    if (handle !== undefined) {
      this.deps.clearTimeout(handle);
      this.timers.delete(name);
    }
  }

  /** Stops timers and the stream; nothing new starts after this. */
  halt() {
    this.stopped = true;
    for (const name of [...this.timers.keys()]) {
      this.clearTimer(name);
    }
    this.stream?.stop();
    this.stream = null;
  }

  /** Drops everything in memory: chats, edits, bodies. */
  dropMemory() {
    this.generation += 1;
    this.replica = createReplica();
    this.queue.clear();
    this.bodies.clear();
    this.synced = false;
    this.ownerConfirmed = false;
  }

  async fetchJson<T>(url: string, body?: unknown): Promise<T> {
    const response = await this.deps.fetch(url, {
      cache: "no-store",
      ...(body === undefined
        ? { headers: { accept: "application/json" } }
        : {
            method: "POST",
            headers: {
              accept: "application/json",
              "content-type": "application/json",
            },
            body: JSON.stringify(body),
          }),
    });
    if (!response.ok) {
      throw new HttpError(response.status);
    }
    return (await response.json()) as T;
  }

  private scheduleOverlayExpiry() {
    const at = nextOverlayExpiry(this.replica);
    if (at === null) {
      this.clearTimer("overlay");
      return;
    }
    this.setTimer("overlay", Math.max(0, at - this.deps.now()), () => {
      this.replica = expireOverlays(this.replica, this.deps.now());
      this.notify();
    });
  }
}

export function isStatus(error: unknown, status: number): boolean {
  return error instanceof HttpError && error.status === status;
}
