import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { primaryId, timestamps, timestamptz } from "../columns";
import { attachment } from "./attachment";
import { user } from "./auth";

export const TRANSCRIPTION_STATUSES = [
  "queued",
  "sending",
  "transcribing",
  "completed",
  "failed",
] as const;

export const TRANSCRIPTION_ERRORS = [
  "unreadable",
  "unavailable",
  "timeout",
] as const;

/**
 * One attempt at transcribing an attached recording
 * (`src/lib/transcription/worker.ts`). The row is the work's whole state,
 * so any server process can carry on where another stopped:
 *
 * - `queued`: the file is in our storage. `sending`: it is on its way to
 *   the provider (a process that died here may have left a file or a job
 *   there; the row's id is their reference, so they are found again).
 *   `transcribing`: the provider works on `providerJobId`. `completed` and
 *   `failed` are final; trying again is a new row.
 * - `leaseToken`/`leaseUntil`: the one process working on the row. A row
 *   whose lease ran out is taken over by the scheduler. A future
 *   `leaseUntil` without a token only postpones the next try.
 * - `cleanupDue`: something of it may still be at the provider. It is set
 *   before anything is sent and cleared once the file and the job are
 *   confirmed deleted there.
 *
 * Its charge is the `model_call` row `transcription:<id>`. The row outlives
 * its attachment (null) and its user (null): deleting either while the
 * provider works must neither lose the charge nor leave the file there. It
 * holds no name and no content.
 */
export const transcription = pgTable(
  "transcription",
  {
    id: primaryId(),
    attachmentId: uuid(),
    userId: uuid(),
    status: text({ enum: TRANSCRIPTION_STATUSES }).notNull().default("queued"),
    /** Why it failed (`failed` only). */
    error: text({ enum: TRANSCRIPTION_ERRORS }),
    /** The recording's format, a key of `RECORDING_TYPES`. */
    format: text().notNull(),
    /** Times the file was sent (or tried to be). */
    attempts: integer().notNull().default(0),
    providerFileId: text(),
    providerJobId: text(),
    cleanupDue: boolean().notNull().default(false),
    /** The length the provider reported. */
    durationMs: integer(),
    /** No speech was found in it. */
    silent: boolean().notNull().default(false),
    /** The transcript was cut to `MAX_TEXT_BYTES`. */
    truncated: boolean().notNull().default(false),
    leaseToken: uuid(),
    leaseUntil: timestamptz(),
    finishedAt: timestamptz(),
    ...timestamps(),
  },
  (table) => [
    foreignKey({
      name: "transcription_attachment_id_fkey",
      columns: [table.attachmentId],
      foreignColumns: [attachment.id],
    }).onDelete("set null"),
    foreignKey({
      name: "transcription_user_id_fkey",
      columns: [table.userId],
      foreignColumns: [user.id],
    }).onDelete("set null"),
    index("transcription_attachment_id_idx").on(
      table.attachmentId,
      table.createdAt,
    ),
    index("transcription_user_id_idx").on(table.userId),
    // One attempt at a time, and none after one that worked.
    uniqueIndex("transcription_one_live_key")
      .on(table.attachmentId)
      .where(sql`${table.status} <> 'failed'`),
    // The scheduler's scan: work to carry on with, by lease.
    index("transcription_due_idx")
      .on(table.leaseUntil)
      .where(
        sql`${table.status} in ('queued', 'sending', 'transcribing') or ${table.cleanupDue}`,
      ),
    check(
      "transcription_status_check",
      sql`${table.status} in ('queued', 'sending', 'transcribing', 'completed', 'failed')`,
    ),
  ],
);
