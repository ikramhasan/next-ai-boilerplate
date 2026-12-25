import "server-only";
import { createHash } from "node:crypto";
import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { user } from "@/db/schema/auth";
import { modelCall } from "@/db/schema/chat";
import { transcription } from "@/db/schema/transcription";
import { DEFAULT_CREDIT_MARKUP_BPS } from "@/lib/ai/limits";
import { reportGeneration } from "@/lib/analytics/ai";
import {
  RECORDING_TYPES,
  type RecordingFormat,
} from "@/lib/attachments/file-types";
import { capText } from "@/lib/attachments/text";
import { log } from "@/lib/log";
import { storedStorageKey } from "@/lib/storage/keys";
import { deleteObject, getObject, putObject } from "@/lib/storage/s3";
import { transcriptionCharge, transcriptionSeconds } from "./charge";
import { transcriptionProvider } from "./provider";
import { renderTranscript } from "./transcript";
import { ProviderError, type ProviderJob } from "./types";

/*
 * The work on a `transcription` row, from "the file is in our storage" to
 * "the transcript is, and nothing is left at the provider". It takes
 * minutes, so no request waits for it: the route that starts one kicks it
 * off in this process, and the scheduler takes over any row whose process
 * died (its lease ran out) or gave up for now.
 *
 * Every step can be repeated: the row says how far it got, and what a dead
 * process may have sent without noting it down is found at the provider by
 * our reference before anything is sent again.
 *
 * Money (`charge.ts`): the reserve is charged before the row exists for the
 * worker. A finished job is settled to the length the provider reports,
 * whether or not the user still has the file: cancelling after the provider
 * began does not make it free. A failure gives the reserve back: the
 * provider bills finished jobs only.
 */

type Row = typeof transcription.$inferSelect;

const LEASE_MS = 90_000;
const HEARTBEAT_MS = 30_000;
/** Give up on a recording this long after it was started. */
const DEADLINE_MS = 2 * 60 * 60 * 1000;
/** The next look at a job the provider would not let us delete yet. */
const BUSY_RETRY_MS = 60_000;
/** …and after a cleanup that failed. */
const CLEANUP_RETRY_MS = 60 * 60 * 1000;
/** …and at a row after an error of our own (database, storage). */
const ERROR_RETRY_MS = 30_000;
/**
 * …and at one let go while its job was being created: long enough for the
 * job to show in the provider's list, or it would be created twice.
 */
const STARTED_RETRY_MS = 15_000;
/** The provider deletes everything by itself after 30 days. */
const PROVIDER_RETENTION_DAYS = 31;
/** Files on their way to the provider at once, per server process. */
const MAX_SENDING = 2;
/** Rows the scheduler starts per tick. */
const RESUME_BATCH = 20;

/** A transcription with these is running. */
export const ACTIVE_STATUSES = ["queued", "sending", "transcribing"] as const;

/** Waits between tries and between looks; tests shorten them. */
export interface WorkerTiming {
  /** Before each further try to send; as many tries as entries, plus one. */
  sendRetryMs: readonly number[];
  /** Until the next look at a job, by its age. */
  pollMs: (ageMs: number) => number;
}

const TIMING: WorkerTiming = {
  sendRetryMs: [5000, 20_000],
  // Every second for a voice note, every ten for a long meeting.
  pollMs: (ageMs) => Math.min(1000 + ageMs / 15, 10_000),
};

export const callKeyOf = (id: string) => `transcription:${id}`;

/** The process is stopping, or another one took the row over. */
class LetGo extends Error {
  constructor(
    /** Nobody should take the row before this long. */
    readonly pauseMs = 0,
  ) {
    super();
  }
}

const stopping = new AbortController();
const running = new Map<string, Promise<void>>();

let sending = 0;
const waitingToSend: (() => void)[] = [];

/** Run `work` once fewer than `MAX_SENDING` others do. */
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (sending >= MAX_SENDING) {
    await new Promise<void>((resolve) => waitingToSend.push(resolve));
  }
  sending++;
  try {
    return await work();
  } finally {
    sending--;
    waitingToSend.shift()?.();
  }
}

/** One process's hold on a row. */
class Lease {
  readonly token = crypto.randomUUID();
  private readonly lost = new AbortController();
  readonly signal = AbortSignal.any([this.lost.signal, stopping.signal]);
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(readonly id: string) {}

  private get mine() {
    return and(
      eq(transcription.id, this.id),
      eq(transcription.leaseToken, this.token),
    );
  }

  async take(): Promise<Row | null> {
    const [row] = await db
      .update(transcription)
      .set({ leaseToken: this.token, leaseUntil: inFuture(LEASE_MS) })
      .where(and(eq(transcription.id, this.id), due()))
      .returning();
    if (!row) {
      return null;
    }
    this.timer = setInterval(() => {
      db.update(transcription)
        .set({ leaseUntil: inFuture(LEASE_MS) })
        .where(this.mine)
        .returning({ id: transcription.id })
        .then((kept) => {
          if (kept.length === 0) {
            this.lost.abort();
          }
        })
        // The database is away: the lease runs out by itself.
        .catch(() => undefined);
    }, HEARTBEAT_MS);
    this.timer.unref();
    return row;
  }

  /** Write to the row while it is ours; throws `LetGo` when it is not. */
  async save(
    values: Partial<typeof transcription.$inferInsert>,
    tx: Pick<typeof db, "update"> = db,
  ): Promise<Row> {
    const [row] = await tx
      .update(transcription)
      .set(values)
      .where(this.mine)
      .returning();
    if (!row) {
      throw new LetGo();
    }
    return row;
  }

  async wait(ms: number): Promise<void> {
    if (!this.signal.aborted && ms > 0) {
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        this.signal.addEventListener("abort", done);
      });
    }
    if (this.signal.aborted) {
      throw new LetGo();
    }
  }

  /** `call`'s answer, or `LetGo` at once when the row is no longer ours. */
  async during<T>(call: Promise<T>): Promise<T> {
    const { promise: gone, reject } = Promise.withResolvers<never>();
    const letGo = () => reject(new LetGo());
    this.signal.addEventListener("abort", letGo);
    if (this.signal.aborted) {
      letGo();
    }
    try {
      return await Promise.race([call, gone]);
    } finally {
      this.signal.removeEventListener("abort", letGo);
    }
  }

  /** Give the row back: at once for anyone, or not before `afterMs`. */
  async release(afterMs = 0): Promise<void> {
    clearInterval(this.timer);
    await db
      .update(transcription)
      .set({
        leaseToken: null,
        leaseUntil: afterMs > 0 ? inFuture(afterMs) : null,
      })
      .where(this.mine)
      .catch(() => undefined);
  }
}

const inFuture = (ms: number) =>
  sql`now() + make_interval(secs => ${ms / 1000})`;

/** Rows with work left that nobody holds. */
const due = () =>
  and(
    or(
      inArray(transcription.status, [...ACTIVE_STATUSES]),
      transcription.cleanupDue,
    ),
    or(
      isNull(transcription.leaseUntil),
      lt(transcription.leaseUntil, sql`now()`),
    ),
  );

const kindOf = (format: string) =>
  RECORDING_TYPES[format as RecordingFormat]?.kind ?? "audio";

/** The attachment while the user still has it and waits for its text. */
async function waitingAttachment(row: Row) {
  if (!row.attachmentId) {
    return null;
  }
  const [found] = await db
    .select({
      originalKey: attachment.originalKey,
      size: attachment.originalByteSize,
      storageKey: attachment.storageKey,
    })
    .from(attachment)
    .where(
      and(
        eq(attachment.id, row.attachmentId),
        eq(attachment.status, "pending"),
      ),
    );
  return found?.originalKey && found.size
    ? {
        originalKey: found.originalKey,
        size: found.size,
        storageKey: found.storageKey,
      }
    : null;
}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Taken first by whatever writes a transcription and its charge: deleting
 * the account locks the same rows in an order of its own, and now waits
 * for this one row instead of for each of them. False: no such account.
 */
export async function holdOwner(
  tx: Transaction,
  userId: string | null,
): Promise<boolean> {
  if (!userId) {
    return false;
  }
  const held = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.id, userId))
    .for("key share");
  return held.length > 0;
}

/** End the row without a transcript, giving the reserve back. */
async function fail(
  lease: Lease,
  row: Row,
  error: NonNullable<Row["error"]>,
): Promise<Row> {
  return db.transaction(async (tx) => {
    await holdOwner(tx, row.userId);
    const failed = await lease.save(
      { status: "failed", error, finishedAt: new Date() },
      tx,
    );
    await tx
      .delete(modelCall)
      .where(
        and(
          eq(modelCall.callKey, callKeyOf(row.id)),
          eq(modelCall.status, "started"),
        ),
      );
    return failed;
  });
}

const REASONS = {
  retry: "unavailable",
  refused: "unavailable",
  unreadable: "unreadable",
} as const;

/** What an earlier try left at the provider under our reference. */
async function adopt(lease: Lease, row: Row): Promise<Row> {
  const { fileIds, jobIds } = await lease.during(
    transcriptionProvider().find(row.id),
  );
  const [fileId] = fileIds;
  const [jobId] = jobIds;
  return lease.save({
    providerFileId: fileId ?? null,
    providerJobId: jobId ?? null,
    ...(jobId ? { status: "transcribing" as const } : {}),
  });
}

/** One try to get the file transcribing at the provider. */
async function sendOnce(lease: Lease, before: Row): Promise<Row> {
  let row = before;
  const provider = transcriptionProvider();
  if (row.attempts > 0) {
    row = await adopt(lease, row);
    if (row.status === "transcribing") {
      return row;
    }
  }
  row = await lease.save({
    status: "sending",
    attempts: row.attempts + 1,
    cleanupDue: true,
  });
  let fileId = row.providerFileId;
  if (!fileId) {
    const file = await waitingAttachment(row);
    const object =
      file &&
      (await lease.during(getObject(storedStorageKey(file.originalKey))));
    if (!object) {
      // Removed by the user, before anything was started.
      return fail(lease, row, "unavailable");
    }
    fileId = await provider.upload({
      body: object.body,
      size: file.size,
      extension: row.format,
      reference: row.id,
      signal: lease.signal,
    });
    row = await lease.save({ providerFileId: fileId });
  }
  // The last moment to back out for free.
  if (!(await waitingAttachment(row))) {
    return fail(lease, row, "unavailable");
  }
  const jobId = await lease
    .during(provider.start(fileId, row.id))
    .catch((error: unknown) => {
      throw error instanceof LetGo ? new LetGo(STARTED_RETRY_MS) : error;
    });
  return lease.save({ providerJobId: jobId, status: "transcribing" });
}

/** The provider's refusal of a try to send; rethrows anything else. */
function refusalOf(lease: Lease, error: unknown): ProviderError {
  if (lease.signal.aborted) {
    throw error instanceof LetGo ? error : new LetGo();
  }
  if (!(error instanceof ProviderError)) {
    throw error;
  }
  if (error.reason === "refused") {
    log.error("[transcription] the provider refuses files", error);
  }
  return error;
}

async function send(
  lease: Lease,
  before: Row,
  timing: WorkerTiming,
): Promise<Row> {
  let row = before;
  for (let attempt = 0; ; attempt++) {
    try {
      return await inTurn(() => sendOnce(lease, row));
    } catch (error) {
      const { reason } = refusalOf(lease, error);
      const delay = timing.sendRetryMs[attempt];
      if (reason !== "retry" || delay === undefined) {
        return fail(lease, row, REASONS[reason]);
      }
      await lease.wait(delay);
      row = await lease.save({ updatedAt: new Date() });
    }
  }
}

const ageOf = (row: Row) => Date.now() - row.createdAt.getTime();

/** Look at the job until it ends. */
async function follow(
  lease: Lease,
  row: Row & { providerJobId: string },
  timing: WorkerTiming,
): Promise<ProviderJob> {
  const since = Date.now();
  for (;;) {
    try {
      const job = await lease.during(
        transcriptionProvider().job(row.providerJobId),
      );
      if (job?.status !== "running") {
        return job ?? { status: "failed", durationMs: null, unreadable: false };
      }
    } catch (error) {
      // Away for a moment: it works on without us.
      if (!(error instanceof ProviderError && error.reason === "retry")) {
        throw error;
      }
    }
    if (ageOf(row) > DEADLINE_MS) {
      return { status: "running", durationMs: null, unreadable: false };
    }
    await lease.wait(timing.pollMs(Date.now() - since));
  }
}

const encoder = new TextEncoder();

/** Settle a finished job and, if the user still has the file, keep its text. */
async function finish(
  lease: Lease,
  row: Row & { providerJobId: string },
  durationMs: number | null,
): Promise<Row> {
  const file = await waitingAttachment(row);
  let stored: {
    bytes: Uint8Array;
    silent: boolean;
    truncated: boolean;
  } | null = null;
  if (file) {
    const rendered = renderTranscript(
      await lease.during(transcriptionProvider().transcript(row.providerJobId)),
      { kind: kindOf(row.format), durationMs },
    );
    const { text, truncated } = capText(rendered.text);
    stored = {
      bytes: encoder.encode(text),
      silent: rendered.silent,
      truncated,
    };
    await lease.during(
      putObject({
        key: storedStorageKey(file.storageKey),
        body: stored.bytes,
        contentType: "text/plain",
        contentLength: stored.bytes.byteLength,
      }),
    );
  }
  const now = new Date();
  const { done, kept } = await db.transaction(async (tx) => {
    await holdOwner(tx, row.userId);
    if (row.attachmentId) {
      // Before the transcription's row: removing the attachment locks them
      // in this order.
      await tx
        .select({ id: attachment.id })
        .from(attachment)
        .where(eq(attachment.id, row.attachmentId))
        .for("update");
    }
    const done = await lease.save(
      {
        status: "completed",
        durationMs,
        silent: stored?.silent ?? false,
        truncated: stored?.truncated ?? false,
        finishedAt: now,
      },
      tx,
    );
    const [call] = await tx
      .select({
        id: modelCall.id,
        startedAt: modelCall.startedAt,
        markupBps: modelCall.creditMarkupBps,
      })
      .from(modelCall)
      .where(
        and(
          eq(modelCall.callKey, callKeyOf(row.id)),
          eq(modelCall.status, "started"),
        ),
      )
      .for("update");
    if (call) {
      await tx
        .update(modelCall)
        .set({
          status: "completed",
          finishedAt: now,
          latencyMs: now.getTime() - call.startedAt.getTime(),
          // Without a length the reserve stands.
          ...(durationMs === null
            ? {}
            : transcriptionCharge(
                transcriptionSeconds(durationMs),
                call.markupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
                "reported",
              )),
        })
        .where(eq(modelCall.id, call.id));
    }
    const kept =
      stored && row.attachmentId
        ? await tx
            .update(attachment)
            .set({
              status: "ready",
              byteSize: stored.bytes.byteLength,
              contentHash: createHash("sha256")
                .update(stored.bytes)
                .digest("hex"),
            })
            .where(
              and(
                eq(attachment.id, row.attachmentId),
                eq(attachment.status, "pending"),
              ),
            )
            .returning({ id: attachment.id })
        : [];
    return { done, kept: kept.length > 0 };
  });
  reportGeneration(callKeyOf(row.id));
  if (file && !kept) {
    // Removed while the transcript was being stored.
    await deleteObject(storedStorageKey(file.storageKey));
  }
  return done;
}

/** Delete the file and the job at the provider. False: not possible yet. */
async function cleanUp(lease: Lease, row: Row): Promise<boolean> {
  const provider = transcriptionProvider();
  const files = new Set([row.providerFileId]);
  const jobs = new Set([row.providerJobId]);
  // More than one try, or none that got an answer: there may be others.
  if (row.attempts > 1 || !(row.providerFileId && row.providerJobId)) {
    const found = await lease.during(provider.find(row.id));
    for (const id of found.fileIds) {
      files.add(id);
    }
    for (const id of found.jobIds) {
      jobs.add(id);
    }
  }
  for (const id of jobs) {
    if (id && !(await lease.during(provider.deleteJob(id)))) {
      return false;
    }
  }
  for (const id of files) {
    if (id) {
      await lease.during(provider.deleteFile(id));
    }
  }
  await lease.save({
    cleanupDue: false,
    providerFileId: null,
    providerJobId: null,
  });
  return true;
}

const hasJob = (row: Row): row is Row & { providerJobId: string } =>
  row.providerJobId !== null;

/** Why a job that did not complete failed. */
function errorOf(job: ProviderJob): NonNullable<Row["error"]> {
  if (job.status === "running") {
    return "timeout";
  }
  return job.unreadable ? "unreadable" : "unavailable";
}

/** Follow the provider's job to its end, and take its transcript. */
async function conclude(
  lease: Lease,
  row: Row & { providerJobId: string },
  timing: WorkerTiming,
): Promise<Row> {
  try {
    const job = await follow(lease, row, timing);
    if (job.status !== "completed") {
      return await fail(lease, row, errorOf(job));
    }
    return await finish(lease, row, job.durationMs);
  } catch (error) {
    if (error instanceof LetGo || ageOf(row) <= DEADLINE_MS) {
      throw error;
    }
    log.error("[transcription] gave up on a transcription", error);
    return fail(lease, row, "timeout");
  }
}

/** `cleanUp`, and how long to leave the row alone afterwards (ms). */
async function cleanUpOrLater(lease: Lease, row: Row): Promise<number> {
  try {
    return (await cleanUp(lease, row)) ? 0 : BUSY_RETRY_MS;
  } catch (error) {
    if (!(error instanceof ProviderError)) {
      throw error;
    }
    log.warn("[transcription] could not clean up at the provider", error);
    return CLEANUP_RETRY_MS;
  }
}

/** The row to its end; how long to leave it alone afterwards (ms). */
async function work(
  lease: Lease,
  taken: Row,
  timing: WorkerTiming,
): Promise<number> {
  let row = taken;
  if (row.status === "queued" || row.status === "sending") {
    row =
      ageOf(row) > DEADLINE_MS
        ? await fail(lease, row, "timeout")
        : await send(lease, row, timing);
  }
  if (row.status === "transcribing" && hasJob(row)) {
    row = await conclude(lease, row, timing);
  }
  return row.cleanupDue ? cleanUpOrLater(lease, row) : 0;
}

/**
 * Work on a transcription until it is done, unless another process holds
 * it. Never throws: what goes wrong here is tried again by the scheduler.
 */
export async function runTranscription(
  id: string,
  timing: WorkerTiming = TIMING,
): Promise<void> {
  const lease = new Lease(id);
  let pauseMs = 0;
  try {
    const row = await lease.take();
    if (row) {
      pauseMs = await work(lease, row, timing);
    }
  } catch (error) {
    if (error instanceof LetGo) {
      pauseMs = error.pauseMs;
    } else if (!lease.signal.aborted) {
      log.error("[transcription] a step failed, trying again later", error);
      pauseMs = ERROR_RETRY_MS;
    }
  } finally {
    await lease.release(pauseMs);
  }
}

/** Start working on a transcription in this process, without waiting. */
export function kickTranscription(id: string): void {
  if (running.has(id) || stopping.signal.aborted) {
    return;
  }
  running.set(
    id,
    runTranscription(id).finally(() => running.delete(id)),
  );
}

/**
 * The scheduler's minute: carry on with what nobody works on, and forget
 * finished rows whose attachment is gone. Returns how many it started.
 */
export async function resumeTranscriptions(): Promise<number> {
  await db
    .update(transcription)
    .set({ cleanupDue: false })
    .where(
      and(
        transcription.cleanupDue,
        inArray(transcription.status, ["completed", "failed"]),
        lt(
          transcription.createdAt,
          sql`now() - make_interval(days => ${PROVIDER_RETENTION_DAYS})`,
        ),
      ),
    );
  await db
    .delete(transcription)
    .where(
      and(
        isNull(transcription.attachmentId),
        inArray(transcription.status, ["completed", "failed"]),
        eq(transcription.cleanupDue, false),
      ),
    );
  const rows = await db
    .select({ id: transcription.id })
    .from(transcription)
    .where(due())
    .orderBy(transcription.createdAt)
    .limit(RESUME_BATCH);
  const idle = rows.filter((row) => !running.has(row.id));
  for (const row of idle) {
    kickTranscription(row.id);
  }
  return idle.length;
}

/**
 * Shutdown: stop where each one is and give the rows back, so the next
 * server carries on at once instead of waiting for the leases to run out.
 */
export async function stopTranscriptions(): Promise<void> {
  stopping.abort();
  await Promise.all(running.values());
}
