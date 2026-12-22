import { log } from "@/lib/log";
import {
  MAX_MUTATIONS_PER_PUSH,
  type MutationRefusal,
  type PushResponse,
  type SyncMutation,
} from "@/lib/sync/protocol";
import {
  type EngineContext,
  HttpError,
  isStatus,
  type RefusalCode,
} from "./engine-context";
import { backoffMs } from "./engine-deps";
import {
  handleUnauthorized,
  persistWrite,
  reloadPending,
  removeFromOutbox,
} from "./engine-local";
import { requestPull, takePull } from "./engine-pull";
import { settlePending } from "./replica";

/*
 * Sending queued edits. One tab at a time (Web Lock `sync-outbox`; without
 * locks, one flush per tab), oldest first, at most a push's worth. The
 * answer's pull settles the edits in the same step. `not-found` and
 * `invalid` are final; `rate-limited` waits 5 s; network and server errors
 * back off, and after a server error edits go one at a time so a poisoned
 * one is known: at 8 failures it is dropped (`failed`) so it cannot block
 * the queue.
 */

const PUSH_URL = "/api/sync/mutations";
const OUTBOX_LOCK = "sync-outbox";
const RATE_LIMIT_WAIT_MS = 5000;
const OUTBOX_LOCK_RETRY_MS = 1000;
const MAX_SERVER_FAILURES = 8;

/** Edits not confirmed yet, oldest first. */
export function sendable(ctx: EngineContext): SyncMutation[] {
  return ctx.replica.pending.filter(
    (mutation) => ctx.queue.get(mutation.id)?.confirmedSeq === null,
  );
}

function refuse(
  ctx: EngineContext,
  mutations: readonly SyncMutation[],
  code: RefusalCode,
) {
  const removed = removeFromOutbox(ctx, mutations);
  ctx.replica = settlePending(
    ctx.replica,
    new Set(mutations.map((mutation) => mutation.id)),
  );
  for (const mutation of mutations) {
    ctx.queue.delete(mutation.id);
  }
  ctx.notify();
  for (const mutation of mutations) {
    ctx.emit("refused", mutation, code);
  }
  return removed;
}

async function recordServerFailure(ctx: EngineContext, head: SyncMutation) {
  ctx.serverFailureStreak += 1;
  const meta = ctx.queue.get(head.id);
  if (!meta) {
    return;
  }
  meta.failures += 1;
  if (meta.failures >= MAX_SERVER_FAILURES) {
    await refuse(ctx, [head], "failed");
    return;
  }
  const { key, failures } = meta;
  if (key !== null) {
    await persistWrite(ctx, (handle) =>
      handle.update(key, { mutation: head, failures }),
    );
  }
}

function retryLater(ctx: EngineContext, ms: number) {
  ctx.setTimer("flush-retry", ms, () => void flush(ctx));
}

type BatchOutcome = "continue" | "stop";

/** A push that got no answer: decide what happens to the batch. */
async function pushFailed(
  ctx: EngineContext,
  batch: readonly SyncMutation[],
  error: unknown,
): Promise<BatchOutcome> {
  if (isStatus(error, 401)) {
    await handleUnauthorized(ctx);
    return "stop";
  }
  if (isStatus(error, 400)) {
    // The request as a whole was refused: these edits never will be sent.
    await refuse(ctx, batch, "invalid");
    return "continue";
  }
  const head = batch[0];
  ctx.setOffline(!(error instanceof HttpError));
  if (error instanceof HttpError && head) {
    await recordServerFailure(ctx, head);
  }
  retryLater(ctx, backoffMs(ctx.flushAttempt++, ctx.deps.random));
  return "stop";
}

interface Sorted {
  confirmed: SyncMutation[];
  refused: { mutation: SyncMutation; code: MutationRefusal }[];
  rateLimited: boolean;
}

function sortResults(
  batch: readonly SyncMutation[],
  response: PushResponse,
): Sorted {
  const byId = new Map(batch.map((mutation) => [mutation.id, mutation]));
  const sorted: Sorted = { confirmed: [], refused: [], rateLimited: false };
  for (const result of response.results) {
    const mutation = byId.get(result.id);
    if (!mutation) {
      continue;
    }
    if (result.ok) {
      sorted.confirmed.push(mutation);
    } else if (result.code === "rate-limited") {
      // The server stops at the first: the rest stay queued too.
      sorted.rateLimited = true;
      break;
    } else {
      sorted.refused.push({ mutation, code: result.code });
    }
  }
  return sorted;
}

async function pushAnswered(
  ctx: EngineContext,
  batch: readonly SyncMutation[],
  response: PushResponse,
  since: number,
  gen: number,
): Promise<BatchOutcome> {
  ctx.setOffline(false);
  ctx.flushAttempt = 0;
  ctx.serverFailureStreak = 0;
  const sorted = sortResults(batch, response);
  const refused = sorted.refused.map((entry) => entry.mutation);
  // Read the outbox keys before `takePull` forgets the settled edits.
  const removed = removeFromOutbox(ctx, [...sorted.confirmed, ...refused]);
  const next = takePull(ctx, response.sync, since, gen, {
    confirmed: sorted.confirmed,
    refused,
  });
  for (const entry of sorted.refused) {
    ctx.emit("refused", entry.mutation, entry.code);
  }
  await removed;
  if (next === "again") {
    void requestPull(ctx);
  }
  if (ctx.stopped) {
    return "stop";
  }
  if (sorted.rateLimited) {
    retryLater(ctx, RATE_LIMIT_WAIT_MS);
    return "stop";
  }
  return "continue";
}

async function sendBatch(ctx: EngineContext): Promise<BatchOutcome> {
  // After a server error, one at a time: the failing edit is then known.
  const size = ctx.serverFailureStreak > 0 ? 1 : MAX_MUTATIONS_PER_PUSH;
  const batch = sendable(ctx).slice(0, size);
  if (batch.length === 0) {
    return "stop";
  }
  if (!ctx.deps.isOnline()) {
    ctx.setOffline(true);
    return "stop";
  }
  const gen = ctx.generation;
  const since = ctx.replica.cursor;
  ctx.requestSeq += 1;
  let response: PushResponse;
  try {
    response = await ctx.fetchJson<PushResponse>(PUSH_URL, {
      since,
      mutations: batch,
    });
  } catch (error) {
    return gen === ctx.generation ? pushFailed(ctx, batch, error) : "stop";
  }
  if (gen !== ctx.generation) {
    // The replica changed owner meanwhile: this answer is not ours.
    return "stop";
  }
  return pushAnswered(ctx, batch, response, since, gen);
}

async function sendAll(ctx: EngineContext) {
  // Another tab may have queued or sent edits since this one looked.
  await reloadPending(ctx);
  while (!ctx.stopped && (await sendBatch(ctx)) === "continue") {
    // Next batch.
  }
}

async function sendUnderLock(ctx: EngineContext) {
  const { locks } = ctx.deps;
  if (!locks) {
    await sendAll(ctx);
    return;
  }
  await locks.request(OUTBOX_LOCK, { ifAvailable: true }, async (lock) => {
    if (!lock) {
      // Another tab is sending and reloads the outbox as it goes, but may
      // be finishing: look again shortly.
      retryLater(ctx, OUTBOX_LOCK_RETRY_MS);
      return;
    }
    await sendAll(ctx);
  });
}

/**
 * Sends the queue. Single-flight: a call during a flush makes one more.
 * Never before a pull this session confirmed whose queue it is.
 */
export async function flush(ctx: EngineContext): Promise<void> {
  if (ctx.stopped || !ctx.started || !ctx.ownerConfirmed) {
    return;
  }
  if (ctx.flushing) {
    ctx.flushAgain = true;
    return;
  }
  ctx.flushing = true;
  try {
    do {
      ctx.flushAgain = false;
      await sendUnderLock(ctx);
      ctx.channel?.postMessage({ type: "outbox" });
    } while (ctx.flushAgain && !ctx.stopped);
  } catch (error) {
    log.error("sync: sending edits failed", error);
  } finally {
    ctx.flushing = false;
  }
}
