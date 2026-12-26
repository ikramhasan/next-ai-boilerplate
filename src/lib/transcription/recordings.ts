import "server-only";
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { modelCall } from "@/db/schema/chat";
import { transcription } from "@/db/schema/transcription";
import { readAppSettings } from "@/lib/admin/enforcement";
import { TRANSCRIPTION_MODEL_ID } from "@/lib/ai/limits";
import {
  RECORDING_TYPES,
  type RecordingFormat,
  recordingFormatOfName,
} from "@/lib/attachments/file-types";
import { sanitizeFilename } from "@/lib/attachments/filename";
import {
  MAX_ACTIVE_TRANSCRIPTIONS,
  MAX_RECORDING_SECONDS,
  MAX_TRANSCRIPTION_FAILURES,
  RECORDING_IDLE_MS,
  RECORDING_PART_BYTES,
} from "@/lib/attachments/limits";
import {
  detectRecording,
  RECORDING_HEAD_BYTES,
  type RecordingLength,
  recordingLength,
} from "@/lib/attachments/recording";
import {
  deleteStoredObjects,
  deleteUnattachedAttachment,
  fitsQuota,
  QuotaExceededError,
  storedKeyColumns,
} from "@/lib/attachments/store";
import { attachmentUrl, isAttachmentId } from "@/lib/attachments/url";
import type { SessionUser } from "@/lib/auth/session";
import { getCreditBalance, readCreditBalance } from "@/lib/credits/balance";
import { isDictationEnabled } from "@/lib/dictation/config";
import { newAttachmentKey, storedStorageKey } from "@/lib/storage/keys";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  getObjectRange,
  objectSize,
  putPart,
  startMultipartUpload,
} from "@/lib/storage/s3";
import { transcriptionCharge, transcriptionSeconds } from "./charge";
import type { RecordingRefusal, RecordingState } from "./protocol";
import {
  ACTIVE_STATUSES,
  callKeyOf,
  holdOwner,
  kickTranscription,
} from "./worker";

/*
 * Attaching a recording (audio or video), in the requests the browser
 * makes: open the upload, send the parts, start the transcription, ask how
 * it is going. The attachment row exists from the first one and stays
 * `pending` until the transcript is stored (`worker.ts`), so nothing can
 * send, serve or link it before. Every function takes the session's user
 * and only touches that user's unsent attachments.
 */

export type RecordingError =
  | RecordingRefusal
  | "not_found"
  | "incomplete"
  | "invalid_body"
  | "unsupported_type";

/** A refusal the routes answer with `{ error: code }`. */
export class RecordingRefused extends Error {
  constructor(readonly code: RecordingError) {
    super(`Recording refused: ${code}`);
    this.name = "RecordingRefused";
  }
}

/** Whether recordings are taken: dictation's provider, key and mock. */
const recordingsEnabled = isDictationEnabled;

/**
 * Refuse before anything is stored or sent: transcription off, paused by
 * an admin (the switch stops all new provider spend), or no credits left.
 * Admins are metered, never blocked (`SessionUser.isAdmin`).
 */
async function checkMayTranscribe(user: SessionUser): Promise<void> {
  if (!recordingsEnabled()) {
    throw new RecordingRefused("transcription_unavailable");
  }
  if (!(await readAppSettings()).chatEnabled) {
    throw new RecordingRefused("transcription_paused");
  }
  if (!user.isAdmin && (await getCreditBalance(user.id)).remainingMicros <= 0) {
    throw new RecordingRefused("out_of_credits");
  }
}

/**
 * Delete the user's uploads that stopped half-way (a reload, a lost
 * connection): the browser cannot carry on with them, and each holds the
 * whole file's share of the quota.
 */
async function dropIdleUploads(userId: string): Promise<void> {
  const rows = await db
    .delete(attachment)
    .where(
      and(
        eq(attachment.userId, userId),
        isNotNull(attachment.uploadId),
        lt(attachment.updatedAt, new Date(Date.now() - RECORDING_IDLE_MS)),
      ),
    )
    .returning(storedKeyColumns);
  await deleteStoredObjects(rows);
}

/** Reserve the quota and open the upload; returns the attachment's id. */
export async function openRecording(
  user: SessionUser,
  { filename, size }: { filename: string; size: number },
): Promise<string> {
  await checkMayTranscribe(user);
  await dropIdleUploads(user.id);
  // By its name for now; the first part decides.
  const claimed = recordingFormatOfName(filename) ?? "mp3";
  const originalKey = newAttachmentKey(user.id);
  const uploadId = await startMultipartUpload(
    originalKey,
    "application/octet-stream",
  );
  try {
    return await db.transaction(async (tx) => {
      if (!(await fitsQuota(tx, user.id, size))) {
        throw new QuotaExceededError();
      }
      const [row] = await tx
        .insert(attachment)
        .values({
          userId: user.id,
          storageKey: newAttachmentKey(user.id),
          originalKey,
          originalByteSize: size,
          uploadId,
          filename: sanitizeFilename(filename, claimed),
          mediaType: "text/plain",
          byteSize: 1,
          contentHash: "",
          status: "pending",
        })
        .returning({ id: attachment.id });
      if (!row) {
        throw new Error("The recording's row was not inserted.");
      }
      return row.id;
    });
  } catch (error) {
    await abortMultipartUpload(originalKey, uploadId).catch(() => undefined);
    throw error;
  }
}

/** The user's recording that no message carries yet; refuses otherwise. */
async function ownRecording(userId: string, id: string) {
  const [row] = isAttachmentId(id)
    ? await db
        .select({
          id: attachment.id,
          filename: attachment.filename,
          status: attachment.status,
          originalKey: attachment.originalKey,
          originalByteSize: attachment.originalByteSize,
          uploadId: attachment.uploadId,
          byteSize: attachment.byteSize,
        })
        .from(attachment)
        .where(
          and(
            eq(attachment.id, id),
            eq(attachment.userId, userId),
            isNull(attachment.messageId),
          ),
        )
    : [];
  if (
    !(
      row?.originalKey &&
      row.originalByteSize &&
      recordingFormatOfName(row.filename)
    )
  ) {
    throw new RecordingRefused("not_found");
  }
  return {
    ...row,
    size: row.originalByteSize,
    key: storedStorageKey(row.originalKey),
  };
}

type OwnRecording = Awaited<ReturnType<typeof ownRecording>>;

/** The bytes part `partNumber` (from 1) must have; null: no such part. */
function partSize(size: number, partNumber: number): number | null {
  const start = (partNumber - 1) * RECORDING_PART_BYTES;
  return Number.isSafeInteger(partNumber) && partNumber >= 1 && start < size
    ? Math.min(RECORDING_PART_BYTES, size - start)
    : null;
}

/** Drop a file that turned out not to be one we take. */
async function drop(
  userId: string,
  id: string,
  code: RecordingError,
): Promise<never> {
  await deleteUnattachedAttachment({ id, userId });
  throw new RecordingRefused(code);
}

/** The upload is still going (`dropIdleUploads`). */
async function touch(id: string): Promise<void> {
  await db
    .update(attachment)
    .set({ updatedAt: new Date() })
    .where(eq(attachment.id, id));
}

/**
 * Store one part. `read` gets the length it must have and returns the
 * body, after the checks that need no body. The first part says what the
 * file is, so a wrong one is refused before the rest is sent.
 */
export async function storeRecordingPart(
  user: SessionUser,
  id: string,
  partNumber: number,
  read: (length: number) => Promise<Uint8Array>,
): Promise<void> {
  const row = await ownRecording(user.id, id);
  const length = partSize(row.size, partNumber);
  if (!row.uploadId || length === null) {
    throw new RecordingRefused("not_found");
  }
  await touch(id);
  const body = await read(length);
  if (partNumber === 1 && !detectRecording(body, row.filename)) {
    await drop(user.id, id, "unsupported_type");
  }
  const stored = await putPart({
    key: row.key,
    uploadId: row.uploadId,
    partNumber,
    body,
  });
  if (!stored) {
    throw new RecordingRefused("not_found");
  }
  await touch(id);
}

/** Make the parts one object, once they are all there. */
async function assemble(row: OwnRecording): Promise<void> {
  if (!row.uploadId) {
    return;
  }
  const outcome = await completeMultipartUpload(
    row.key,
    row.uploadId,
    row.size,
  );
  // Gone: this request was sent twice, and the first one completed it.
  if (
    outcome === "incomplete" ||
    (outcome === "gone" && (await objectSize(row.key)) !== row.size)
  ) {
    throw new RecordingRefused("incomplete");
  }
  await db
    .update(attachment)
    .set({ uploadId: null })
    .where(eq(attachment.id, row.id));
}

/** What the stored file is and how long, from its bytes. */
async function inspect(
  row: OwnRecording,
): Promise<{ format: RecordingFormat; length: RecordingLength | null } | null> {
  const read = (start: number, length: number) => {
    const bytes = Math.min(length, row.size - start);
    return bytes > 0 && start >= 0
      ? getObjectRange(row.key, start, bytes)
      : Promise.resolve(new Uint8Array());
  };
  const head = await read(0, RECORDING_HEAD_BYTES);
  const format = detectRecording(head, row.filename);
  return format
    ? { format, length: await recordingLength(format, read, row.size, head) }
    : null;
}

/**
 * Insert the transcription and charge its reserve, together, under the
 * user's lock: files started side by side are looked at one after another,
 * each with the reserves of those before it. Null when the recording
 * already has one that is running or done.
 *
 * A file's own word on its length only sizes the reserve, so a false one
 * makes the provider's bill arrive after the fact. The cap on how many one
 * user may have running bounds that; what they owe then stops the next.
 */
async function reserve(
  user: SessionUser,
  attachmentId: string,
  format: RecordingFormat,
  length: RecordingLength | null,
): Promise<string | null> {
  const { creditMarkupBps } = await readAppSettings();
  const charge = transcriptionCharge(
    transcriptionSeconds(length?.ms ?? null),
    creditMarkupBps,
    "reserve",
  );
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`transcription:${user.id}`}, 0))`,
    );
    if (!(await holdOwner(tx, user.id))) {
      throw new RecordingRefused("not_found");
    }
    const live = await tx
      .select({
        attachmentId: transcription.attachmentId,
        status: transcription.status,
      })
      .from(transcription)
      .where(
        and(
          eq(transcription.userId, user.id),
          or(
            eq(transcription.attachmentId, attachmentId),
            inArray(transcription.status, [...ACTIVE_STATUSES]),
          ),
          ne(transcription.status, "failed"),
        ),
      );
    if (live.some((row) => row.attachmentId === attachmentId)) {
      return null;
    }
    if (live.length >= MAX_ACTIVE_TRANSCRIPTIONS) {
      throw new RecordingRefused("too_many_transcriptions");
    }
    // A file that openly costs more than is left is not started. One that
    // does not say how long it is only needs credits left, like a turn.
    const { remainingMicros } = await readCreditBalance(user.id, tx);
    const enough = length?.declared
      ? remainingMicros >= charge.creditMicros
      : remainingMicros > 0;
    if (!(enough || user.isAdmin)) {
      throw new RecordingRefused("not_enough_credits");
    }
    const [row] = await tx
      .insert(transcription)
      .values({ attachmentId, userId: user.id, format })
      .returning({ id: transcription.id });
    if (!row) {
      throw new Error("The transcription's row was not inserted.");
    }
    await tx.insert(modelCall).values({
      userId: user.id,
      callKey: callKeyOf(row.id),
      stepId: "transcription",
      attempt: 1,
      purpose: "transcription",
      status: "started",
      requestedModelId: TRANSCRIPTION_MODEL_ID,
      servedModelId: TRANSCRIPTION_MODEL_ID,
      creditMarkupBps,
      ...charge,
      startedAt: new Date(),
    });
    return row.id;
  });
}

/**
 * Whether a failure stands: a file the provider cannot read, or one that
 * failed again and again. Failing costs the user nothing, but each try sends
 * the whole file again, in a queue everyone shares.
 */
async function isFinal(id: string, error: string): Promise<boolean> {
  if (error === "unreadable") {
    return true;
  }
  const [failed] = await db
    .select({ count: count() })
    .from(transcription)
    .where(
      and(
        eq(transcription.attachmentId, id),
        eq(transcription.status, "failed"),
      ),
    );
  return (failed?.count ?? 0) >= MAX_TRANSCRIPTION_FAILURES;
}

/**
 * The upload is complete, or its transcription failed: transcribe it. Safe
 * to send twice; one that runs or is done is left alone.
 */
export async function startRecording(
  user: SessionUser,
  id: string,
): Promise<RecordingState> {
  const row = await ownRecording(user.id, id);
  await touch(id);
  await assemble(row);
  const current = await recordingState(user.id, id);
  if (current.state !== "failed" || (await isFinal(id, current.error))) {
    return current;
  }
  await checkMayTranscribe(user);
  const found = await inspect(row);
  if (!found) {
    return drop(user.id, id, "unsupported_type");
  }
  const { format, length } = found;
  if (length?.declared && length.ms > MAX_RECORDING_SECONDS * 1000) {
    return drop(user.id, id, "recording_too_long");
  }
  await db
    .update(attachment)
    .set({
      filename: sanitizeFilename(
        row.filename,
        RECORDING_TYPES[format].extensions[0],
      ),
    })
    .where(eq(attachment.id, id));
  const started = await reserve(user, id, format, length);
  if (started) {
    kickTranscription(started);
  }
  return { state: "transcribing" };
}

/** How the user's unsent recording is doing. */
export async function recordingState(
  userId: string,
  id: string,
): Promise<RecordingState> {
  const row = await ownRecording(userId, id);
  const [latest] = await db
    .select({
      status: transcription.status,
      error: transcription.error,
      silent: transcription.silent,
      truncated: transcription.truncated,
    })
    .from(transcription)
    .where(eq(transcription.attachmentId, id))
    .orderBy(desc(transcription.createdAt), desc(transcription.id))
    .limit(1);
  if (row.status === "ready") {
    const format = recordingFormatOfName(row.filename) ?? "mp3";
    return {
      state: "ready",
      attachment: {
        id,
        url: attachmentUrl(id),
        thumbnailUrl: null,
        mediaType: RECORDING_TYPES[format].mediaType,
        size: row.byteSize,
        width: null,
        height: null,
        filename: row.filename,
        animated: false,
        pages: null,
        truncated: latest?.truncated ?? false,
        silent: latest?.silent ?? false,
      },
    };
  }
  if (!latest) {
    return { state: "failed", error: "not_started" };
  }
  return latest.status === "failed"
    ? { state: "failed", error: latest.error ?? "unavailable" }
    : { state: "transcribing" };
}
