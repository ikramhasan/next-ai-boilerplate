import { log } from "@/lib/log";
import {
  type PullResponse,
  SYNC_PROTOCOL,
  type SyncMutation,
} from "@/lib/sync/protocol";
import { type EngineContext, HttpError, isStatus } from "./engine-context";
import { backoffMs } from "./engine-deps";
import {
  becomeOwner,
  handleUnauthorized,
  persistPull,
  setPersist,
} from "./engine-local";
import { applyPull, type PullSummary, settlePending } from "./replica";

/*
 * Pulls: single-flight, coalesced (requests during a pull make one more),
 * paged while `more`, retried with backoff. A push's answer carries a pull
 * too and goes through `takePull` the same way, settling its edits in the
 * same step so the list never shows the old value in between.
 */

const PULL_URL = "/api/sync";
const POLL_MS = 60_000;

export interface Settlement {
  confirmed: readonly SyncMutation[];
  refused: readonly SyncMutation[];
}

const NOTHING: Settlement = { confirmed: [], refused: [] };

/** The first dot-separated field of the epoch is the protocol. */
function epochProtocol(epoch: string): number {
  const value = Number(epoch.split(".")[0]);
  return Number.isFinite(value) ? value : SYNC_PROTOCOL;
}

function isPullResponse(value: unknown): value is PullResponse {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const pull = value as Partial<PullResponse>;
  return (
    typeof pull.userId === "string" &&
    typeof pull.epoch === "string" &&
    typeof pull.cursor === "number" &&
    Array.isArray(pull.chats) &&
    Array.isArray(pull.deleted)
  );
}

/** Ownership and protocol: whether the answer may be taken in at all. */
function admit(
  ctx: EngineContext,
  response: PullResponse,
): "ok" | "again" | "halt" {
  if (epochProtocol(response.epoch) > SYNC_PROTOCOL) {
    ctx.halt();
    ctx.emit("upgrade-required");
    return "halt";
  }
  if (ctx.userId !== null && response.userId !== ctx.userId) {
    // Another user: everything here was theirs. Start from zero.
    becomeOwner(ctx, response.userId);
    ctx.notify();
    ctx.emit("owner-changed");
    return "again";
  }
  if (ctx.userId === null) {
    becomeOwner(ctx, response.userId);
  }
  ctx.ownerConfirmed = true;
  setPersist(ctx, response.persist);
  return "ok";
}

/** Ids of the settled edits that may leave `pending` with this pull. */
function settledIds(
  ctx: EngineContext,
  response: PullResponse,
  outcome: PullSummary["outcome"],
  settle: Settlement,
): Set<string> {
  for (const mutation of settle.confirmed) {
    const meta = ctx.queue.get(mutation.id);
    if (meta) {
      meta.confirmedSeq = ctx.requestSeq;
    }
  }
  const done = new Set(settle.refused.map((mutation) => mutation.id));
  // A pull that reached the head after the edits ran shows them: they can
  // go now. Otherwise they wait for a later pull (`settleConfirmed`).
  if (!response.more && outcome !== "gap" && outcome !== "restart") {
    for (const mutation of settle.confirmed) {
      done.add(mutation.id);
    }
  }
  return done;
}

function emitSummary(
  ctx: EngineContext,
  summary: PullSummary,
  known: (id: string) => boolean,
) {
  for (const id of summary.deletedIds) {
    ctx.emit("chat-deleted", id);
  }
  for (const id of summary.contentChangedIds) {
    if (known(id)) {
      ctx.emit("content-changed", id);
    }
  }
  for (const id of summary.runEndedIds) {
    ctx.emit("run-ended", id);
  }
}

/**
 * Takes in a pull (or a push's pull) requested from `since` under
 * generation `gen`. `done`: at the head; `again`: pull again now; `halt`:
 * stop (stopped, or the answer belongs to a dropped generation).
 */
export function takePull(
  ctx: EngineContext,
  response: PullResponse,
  since: number,
  gen: number,
  settle: Settlement = NOTHING,
): "done" | "again" | "halt" {
  if (gen !== ctx.generation || ctx.stopped) {
    return "halt";
  }
  const admitted = admit(ctx, response);
  if (admitted !== "ok") {
    return admitted;
  }
  const before = ctx.replica;
  const { state, summary } = applyPull(before, response, ctx.deps.now(), since);
  const done = settledIds(ctx, response, summary.outcome, settle);
  for (const id of done) {
    ctx.queue.delete(id);
  }
  ctx.replica = settlePending(state, done);
  if (summary.replaced || summary.outcome === "restart") {
    ctx.bodies.clear();
  }
  for (const id of summary.deletedIds) {
    ctx.bodies.delete(id);
  }
  ctx.notify();
  emitSummary(ctx, summary, (id) => before.chats.has(id));
  if (summary.outcome === "applied" && ctx.persist) {
    void persistPull(ctx, response, since);
  }
  const atHead =
    !response.more &&
    (summary.outcome === "applied" || summary.outcome === "stale");
  return atHead ? "done" : "again";
}

/** A pull requested after `seq` reached the head: confirmed edits can go. */
function settleConfirmed(ctx: EngineContext, seq: number) {
  const done = new Set<string>();
  for (const [id, meta] of ctx.queue) {
    if (meta.confirmedSeq !== null && meta.confirmedSeq < seq) {
      done.add(id);
    }
  }
  for (const id of done) {
    ctx.queue.delete(id);
  }
  ctx.replica = settlePending(ctx.replica, done);
}

type PullStep = "done" | "again" | "retry";

async function pullOnce(ctx: EngineContext): Promise<PullStep> {
  const gen = ctx.generation;
  const since = ctx.replica.cursor;
  const seq = ++ctx.requestSeq;
  let response: unknown;
  try {
    response = await ctx.fetchJson<unknown>(`${PULL_URL}?since=${since}`);
  } catch (error) {
    if (isStatus(error, 401)) {
      await handleUnauthorized(ctx);
      return "done";
    }
    ctx.setOffline(!(error instanceof HttpError));
    return "retry";
  }
  ctx.setOffline(false);
  if (!isPullResponse(response)) {
    return "retry";
  }
  ctx.pullAttempt = 0;
  const next = takePull(ctx, response, since, gen);
  if (next === "halt") {
    return ctx.stopped ? "done" : "again";
  }
  if (next === "done") {
    ctx.synced = true;
    settleConfirmed(ctx, seq);
    ctx.notify();
  }
  return next;
}

/** Pulls until the head; false when it should be retried later. */
async function pullToHead(ctx: EngineContext): Promise<boolean> {
  // Bounded: a server that never stops saying `more` is a server error.
  for (let pages = 0; pages < 10_000; pages++) {
    if (ctx.stopped) {
      return true;
    }
    if (!ctx.deps.isOnline()) {
      ctx.setOffline(true);
      return true;
    }
    const step = await pullOnce(ctx);
    if (step !== "again") {
      return step === "done";
    }
  }
  return false;
}

async function runPulls(ctx: EngineContext) {
  do {
    ctx.pullAgain = false;
    let ok: boolean;
    try {
      ok = await pullToHead(ctx);
    } catch (error) {
      log.error("sync: a pull failed", error);
      ok = false;
    }
    if (!ok) {
      ctx.setTimer(
        "pull-retry",
        backoffMs(ctx.pullAttempt++, ctx.deps.random),
        () => void requestPull(ctx),
      );
      return;
    }
  } while (ctx.pullAgain && !ctx.stopped);
}

/** Pulls now, or once more after the pull already running. */
export function requestPull(ctx: EngineContext): Promise<void> {
  if (ctx.stopped || !ctx.started) {
    return ctx.pulling ?? Promise.resolve();
  }
  if (ctx.pulling) {
    ctx.pullAgain = true;
    return ctx.pulling;
  }
  ctx.clearTimer("pull-retry");
  ctx.pulling = runPulls(ctx).finally(() => {
    ctx.pulling = null;
  });
  return ctx.pulling;
}

/** The floor: a pull every minute while visible, whatever the stream says. */
export function schedulePoll(ctx: EngineContext) {
  ctx.setTimer("poll", POLL_MS, () => {
    if (ctx.deps.isVisible()) {
      void requestPull(ctx);
    }
    schedulePoll(ctx);
  });
}
