import { pgTable, text } from "drizzle-orm/pg-core";
// Relative, not `@/`: drizzle-kit loads schema files without tsconfig paths.
import { timestamps, timestamptz } from "../columns";

/**
 * One row per recurring background task (`src/lib/scheduler/`), shared by
 * every server process on the database.
 *
 * - `nextRunAt` survives restarts: a task that ran ten minutes before a
 *   deploy is not run again right after it.
 * - `leaseUntil` lets exactly one process run a due task. A process claims
 *   it with one conditional UPDATE, which succeeds only while the lease is
 *   free; a process that dies mid-run loses the lease when it expires.
 */
export const scheduledTask = pgTable("scheduled_task", {
  /** e.g. `attachments-cleanup`. */
  name: text().primaryKey(),
  nextRunAt: timestamptz().notNull().defaultNow(),
  /** While in the future, no other process starts the task. */
  leaseUntil: timestamptz(),
  lastStartedAt: timestamptz(),
  lastFinishedAt: timestamptz(),
  /** The most recent failure, cleared by the next success. */
  lastError: text(),
  ...timestamps(),
});

export type ScheduledTask = typeof scheduledTask.$inferSelect;
