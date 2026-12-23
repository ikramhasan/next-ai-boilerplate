import type {
  ChatBody,
  MutationResult,
  PullResponse,
  PushResponse,
  SyncChat,
  SyncMutation,
} from "@/lib/sync/protocol";
import type { LockManagerLike, TimerHandle } from "./engine-deps";
import { applyMutation } from "./replica-view";
import type { TabChannel, TabMessage } from "./tab-channel";

/*
 * Fakes for the sync engine's tests: a scripted sync server behind
 * `fetch`, a manual clock, Web Locks, a BroadcastChannel hub and
 * localStorage. Test-only (imported by `*.test.ts`).
 */

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

export function chat(n: number, extra: Partial<SyncChat> = {}): SyncChat {
  const time = new Date(Date.UTC(2026, 11, 14, 10, n % 60, n)).toISOString();
  return {
    id: uuid(n),
    title: `Chat ${n}`,
    modelId: "claude-opus-5-6",
    effort: "medium",
    pinned: false,
    archived: false,
    createdAt: time,
    lastMessageAt: time,
    running: false,
    unread: false,
    sharing: null,
    version: 0,
    contentVersion: 1,
    ...extra,
  };
}

export class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

/** Timers that fire only when the test advances the clock. */
export class ManualClock {
  time = 1_000_000;
  private timers = new Map<number, { at: number; run: () => void }>();
  private nextId = 1;

  now = () => this.time;

  setTimeout = (run: () => void, ms: number): TimerHandle => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + ms, run });
    return id;
  };

  clearTimeout = (handle: TimerHandle) => {
    this.timers.delete(handle as number);
  };

  /** Fires every timer due within `ms`, in order, letting each settle. */
  async advance(ms: number) {
    const target = this.time + ms;
    for (;;) {
      let next: [number, { at: number; run: () => void }] | undefined;
      for (const entry of this.timers) {
        if (entry[1].at <= target && (!next || entry[1].at < next[1].at)) {
          next = entry;
        }
      }
      if (!next) {
        break;
      }
      this.timers.delete(next[0]);
      this.time = Math.max(this.time, next[1].at);
      next[1].run();
      await settle();
    }
    this.time = target;
  }
}

/** Lets promises, fake-indexeddb and fetch fakes run. */
export async function settle(rounds = 30) {
  for (let index = 0; index < rounds; index++) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

export class FakeLocks implements LockManagerLike {
  private held = new Set<string>();
  private queues = new Map<string, (() => void)[]>();

  async request<T>(
    name: string,
    options: { ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    if (this.held.has(name)) {
      if (options.ifAvailable) {
        return callback(null);
      }
      await new Promise<void>((resolve, reject) => {
        const queue = this.queues.get(name) ?? [];
        this.queues.set(name, queue);
        queue.push(resolve);
        options.signal?.addEventListener("abort", () => {
          const index = queue.indexOf(resolve);
          if (index !== -1) {
            queue.splice(index, 1);
            reject(new DOMException("Aborted", "AbortError"));
          }
        });
      });
    }
    this.held.add(name);
    try {
      return await callback({ name });
    } finally {
      const next = this.queues.get(name)?.shift();
      if (next) {
        next();
      } else {
        this.held.delete(name);
      }
    }
  }
}

/** BroadcastChannel semantics: delivered later, to every other channel. */
export class ChannelHub {
  private channels = new Set<{
    name: string;
    handlers: Set<(message: TabMessage) => void>;
  }>();
  sent: TabMessage[] = [];

  create = (name: string): TabChannel => {
    const self = { name, handlers: new Set<(message: TabMessage) => void>() };
    this.channels.add(self);
    return {
      postMessage: (message) => {
        this.sent.push(message);
        for (const other of this.channels) {
          if (other !== self && other.name === name) {
            for (const handler of other.handlers) {
              setImmediate(() => handler(message));
            }
          }
        }
      },
      listen: (handler) => {
        self.handlers.add(handler);
        return () => self.handlers.delete(handler);
      },
      close: () => {
        this.channels.delete(self);
      },
    };
  };
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * The sync endpoints over an in-memory feed: every id carries the version
 * of its last change (a row or a tombstone), like `sync_state`.
 */
export class FakeSyncServer {
  userId = "u1";
  epoch = "1.a";
  persist = true;
  pageSize = 500;
  head = 0;
  rows = new Map<string, SyncChat>();
  tombstones = new Map<string, number>();
  unauthorized = false;
  offline = false;
  /** Status for a push containing this mutation (a poisoned edit). */
  failPushWith: ((mutation: SyncMutation) => number | null) | null = null;
  refuse: ((mutation: SyncMutation) => MutationResult | null) | null = null;
  /** Holds pull answers until released. */
  gate: Promise<void> | null = null;
  pulls: number[] = [];
  pushes: SyncMutation[][] = [];
  eventConnections = 0;
  private streams = new Set<ReadableStreamDefaultController<Uint8Array>>();

  change(row: SyncChat) {
    this.head += 1;
    this.rows.set(row.id, { ...row, version: this.head });
  }

  remove(id: string) {
    if (this.rows.delete(id)) {
      this.head += 1;
      this.tombstones.set(id, this.head);
    }
  }

  pull(since: number): PullResponse {
    const changes: { id: string; version: number; row?: SyncChat }[] = [];
    for (const row of this.rows.values()) {
      if (row.version > since) {
        changes.push({ id: row.id, version: row.version, row });
      }
    }
    for (const [id, version] of this.tombstones) {
      if (version > since) {
        changes.push({ id, version });
      }
    }
    changes.sort((a, b) => a.version - b.version);
    const page = changes.slice(0, this.pageSize);
    const more = changes.length > this.pageSize;
    return {
      userId: this.userId,
      epoch: this.epoch,
      persist: this.persist,
      reset: false,
      cursor: more ? (page.at(-1)?.version ?? since) : this.head,
      chats: page.flatMap((entry) => (entry.row ? [entry.row] : [])),
      deleted: page.flatMap((entry) => (entry.row ? [] : [entry.id])),
      more,
    };
  }

  body(id: string): ChatBody | null {
    const row = this.rows.get(id);
    if (!row) {
      return null;
    }
    return {
      chat: row,
      messages: [],
      activeRunId: null,
      branches: {},
      feedback: {},
      branchedFrom: null,
    } as ChatBody;
  }

  /** Sends a poke on every open events stream. */
  poke() {
    const bytes = new TextEncoder().encode("event: poke\ndata:\n\n");
    for (const controller of this.streams) {
      controller.enqueue(bytes);
    }
  }

  /** Ends every open events stream, as the server does every few minutes. */
  endStreams() {
    for (const controller of this.streams) {
      controller.close();
    }
    this.streams.clear();
  }

  private push(since: number, mutations: SyncMutation[]): PushResponse {
    this.pushes.push(mutations);
    const results: MutationResult[] = [];
    for (const mutation of mutations) {
      const refused = this.refuse?.(mutation);
      if (refused) {
        results.push(refused);
        if (!refused.ok && refused.code === "rate-limited") {
          break;
        }
        continue;
      }
      const row = this.rows.get(mutation.args.chatId);
      if (!row) {
        results.push({ id: mutation.id, ok: false, code: "not-found" });
        continue;
      }
      const next = applyMutation(row, mutation);
      if (next) {
        if (next !== row) {
          this.change(next);
        }
      } else {
        this.remove(row.id);
      }
      results.push({ id: mutation.id, ok: true });
    }
    return { results, sync: this.pull(since) };
  }

  private events(signal: AbortSignal | null | undefined): Response {
    this.eventConnections += 1;
    let self: ReadableStreamDefaultController<Uint8Array> | null = null;
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        self = controller;
        this.streams.add(controller);
      },
      cancel: () => {
        if (self) {
          this.streams.delete(self);
        }
      },
    });
    signal?.addEventListener("abort", () => {
      if (self && this.streams.delete(self)) {
        self.error(new DOMException("Aborted", "AbortError"));
      }
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream" },
    });
  }

  fetch = async (
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(String(input), "http://app.test");
    await Promise.resolve();
    if (this.offline) {
      throw new TypeError("Failed to fetch");
    }
    if (this.unauthorized) {
      return json({ error: "unauthorized" }, 401);
    }
    if (url.pathname === "/api/sync") {
      const since = Number(url.searchParams.get("since"));
      this.pulls.push(since);
      if (this.gate) {
        await this.gate;
      }
      return json(this.pull(since));
    }
    if (url.pathname === "/api/sync/events") {
      return this.events(init?.signal);
    }
    if (url.pathname === "/api/sync/mutations") {
      const body = JSON.parse(String(init?.body)) as {
        since: number;
        mutations: SyncMutation[];
      };
      for (const mutation of body.mutations) {
        const status = this.failPushWith?.(mutation);
        if (status) {
          this.pushes.push(body.mutations);
          return json({ error: "failed" }, status);
        }
      }
      return json(this.push(body.since, body.mutations));
    }
    const match = /^\/api\/chats\/([^/]+)$/.exec(url.pathname);
    if (match?.[1]) {
      const body = this.body(decodeURIComponent(match[1]));
      return body ? json(body) : json({ error: "not_found" }, 404);
    }
    return json({ error: "not_found" }, 404);
  };
}
