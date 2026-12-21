import { SYNC_POKE_EVENT } from "@/lib/sync/protocol";
import { backoffMs, type ResolvedDeps, type TimerHandle } from "./engine-deps";
import { readServerSentEvents } from "./sse";

/*
 * The hint stream (`GET /api/sync/events`), held by one tab: the holder of
 * the Web Lock `sync-leader` (every tab, where there are no Web Locks). A
 * poke means "pull now"; the leader passes it on to the other tabs. The
 * server closes the stream every few minutes on purpose, so a clean end
 * reconnects at once; a failure reconnects with backoff. Neither decides
 * anything: the engine pulls once whenever the stream ends, and polls
 * anyway.
 */

const LEADER_LOCK = "sync-leader";
const EVENTS_URL = "/api/sync/events";
/** Hidden longer than this: stop reconnecting until visible again. */
const HIDDEN_IDLE_MS = 3 * 60_000;
/** A "clean" end sooner than this is a failure (no reconnect storm). */
const MIN_HEALTHY_STREAM_MS = 1000;

export interface EventsStreamOptions {
  deps: ResolvedDeps;
  onPoke: () => void;
  /** The stream ended or failed: the engine pulls once. */
  onEnded: () => void;
  onUnauthorized: () => void;
}

export interface EventsStream {
  /** True while this tab holds the stream. */
  isLeader(): boolean;
  /** Online again or visible again: reconnect now if waiting. */
  wake(): void;
  /** Closes the stream and gives up leadership. */
  stop(): void;
}

export function startEventsStream(options: EventsStreamOptions): EventsStream {
  const { deps } = options;
  let active = true;
  let leader = false;
  let attempt = 0;
  let hiddenSince: number | null = null;
  let streamAbort: AbortController | null = null;
  let wakeUp: (() => void) | null = null;
  let sleepTimer: TimerHandle | null = null;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const lockAbort = new AbortController();

  /** Resolves after `ms`, on `wake()` or on `stop()`; null `ms`: no timer. */
  function sleep(ms: number | null): Promise<void> {
    return new Promise((resolve) => {
      wakeUp = () => {
        wakeUp = null;
        if (sleepTimer !== null) {
          deps.clearTimeout(sleepTimer);
          sleepTimer = null;
        }
        resolve();
      };
      if (ms !== null) {
        const done = wakeUp;
        sleepTimer = deps.setTimeout(done, ms);
      }
    });
  }

  function idle(): boolean {
    if (!deps.isOnline()) {
      return true;
    }
    if (deps.isVisible()) {
      hiddenSince = null;
      return false;
    }
    hiddenSince ??= deps.now();
    return deps.now() - hiddenSince > HIDDEN_IDLE_MS;
  }

  async function connect(): Promise<"clean" | "failed" | "unauthorized"> {
    const abort = new AbortController();
    streamAbort = abort;
    const opened = deps.now();
    try {
      const response = await deps.fetch(EVENTS_URL, {
        headers: { accept: "text/event-stream" },
        cache: "no-store",
        signal: abort.signal,
      });
      if (response.status === 401) {
        return "unauthorized";
      }
      if (!(response.ok && response.body)) {
        return "failed";
      }
      attempt = 0;
      await readServerSentEvents(response.body, (event) => {
        if (event.event === SYNC_POKE_EVENT && active) {
          options.onPoke();
        }
      });
      return deps.now() - opened < MIN_HEALTHY_STREAM_MS ? "failed" : "clean";
    } catch {
      return "failed";
    } finally {
      streamAbort = null;
    }
  }

  async function lead() {
    leader = true;
    while (active) {
      if (idle()) {
        await sleep(null);
        continue;
      }
      const outcome = await connect();
      if (!active) {
        break;
      }
      if (outcome === "unauthorized") {
        options.onUnauthorized();
        break;
      }
      options.onEnded();
      if (outcome === "failed") {
        await sleep(backoffMs(attempt++, deps.random));
      }
    }
    leader = false;
  }

  if (deps.locks) {
    deps.locks
      .request(LEADER_LOCK, { signal: lockAbort.signal }, async () => {
        if (!active) {
          return;
        }
        // Held until stop(): the next tab in line takes over when this
        // one closes or stops.
        await Promise.all([lead(), released]);
      })
      .catch(() => undefined);
  } else {
    void lead();
  }

  return {
    isLeader: () => leader,
    wake() {
      hiddenSince = null;
      wakeUp?.();
    },
    stop() {
      active = false;
      lockAbort.abort();
      streamAbort?.abort();
      wakeUp?.();
      release();
    },
  };
}
