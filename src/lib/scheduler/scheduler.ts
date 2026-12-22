import { log } from "@/lib/log";
import "server-only";
import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { scheduledTask } from "@/db/schema/scheduled-task";
import { traced } from "@/lib/analytics/server";

/*
 * Recurring background tasks, run inside the app's own server processes.
 *
 * Every process ticks once a minute and asks Postgres whether a task is
 * due. Claiming it is one conditional UPDATE on the task's `scheduled_task`
 * row, so with any number of instances exactly one runs it, and the next
 * due time lives in the database, so a restart or a deploy neither skips
 * nor repeats a run. A process that dies mid-run holds the lease until it
 * expires; another process then runs the task again. Tasks must therefore
 * be safe to run twice and to stop half-way.
 *
 * All times come from the database clock, so servers with skewed clocks
 * agree. Add a task to `TASKS` in `tasks.ts`.
 */

export interface ScheduledTaskDefinition {
  /** The row's key, e.g. `attachments-cleanup`. */
  name: string;
  /** Time from one successful run to the next. */
  intervalMs: number;
  /** How long one run may take before another process may start it. */
  leaseMs: number;
  /** Time from a failed run to the next attempt. */
  retryMs: number;
  /**
   * Returns a short summary for the log line; an empty one logs nothing
   * (a task that runs every minute and found nothing to do).
   */
  run: () => Promise<string>;
}

const msInterval = (ms: number) =>
  sql`now() + make_interval(secs => ${ms / 1000})`;

/** Claim the task if it is due and nobody holds it. */
export async function claimTask(task: ScheduledTaskDefinition) {
  await db
    .insert(scheduledTask)
    .values({ name: task.name })
    .onConflictDoNothing({ target: scheduledTask.name });
  const [claimed] = await db
    .update(scheduledTask)
    .set({
      leaseUntil: msInterval(task.leaseMs),
      lastStartedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(scheduledTask.name, task.name),
        lte(scheduledTask.nextRunAt, sql`now()`),
        or(
          isNull(scheduledTask.leaseUntil),
          lte(scheduledTask.leaseUntil, sql`now()`),
        ),
      ),
    )
    .returning({ name: scheduledTask.name });
  return claimed !== undefined;
}

/** Release the lease and set the next run, after success or failure. */
async function releaseTask(task: ScheduledTaskDefinition, error: unknown) {
  await db
    .update(scheduledTask)
    .set({
      leaseUntil: null,
      nextRunAt: msInterval(error ? task.retryMs : task.intervalMs),
      lastFinishedAt: sql`now()`,
      lastError: error
        ? (error instanceof Error ? error.message : String(error)).slice(0, 500)
        : null,
      updatedAt: sql`now()`,
    })
    .where(eq(scheduledTask.name, task.name));
}

/**
 * Run every due task this process can claim, one after another. Returns
 * the names of the tasks it ran.
 */
export async function runDueTasks(
  tasks: readonly ScheduledTaskDefinition[],
): Promise<string[]> {
  const ran: string[] = [];
  for (const task of tasks) {
    if (!(await claimTask(task))) {
      continue;
    }
    const started = Date.now();
    let failure: unknown = null;
    try {
      const summary = await traced(`task ${task.name}`, task.run);
      if (summary) {
        log.info(
          `[scheduler] ${task.name}: ${summary} (${Date.now() - started}ms)`,
        );
      }
    } catch (error) {
      failure = error ?? new Error("failed");
      log.error(`[scheduler] ${task.name} failed`, error);
    }
    await releaseTask(task, failure);
    ran.push(task.name);
  }
  return ran;
}

/**
 * Tick every `tickMs` until stopped. `stop()` waits for a run in progress,
 * so shutdown never closes the database under a task.
 */
export function startScheduler(
  tasks: readonly ScheduledTaskDefinition[],
  { tickMs = 60_000 }: { tickMs?: number } = {},
): { stop: () => Promise<void> } {
  let running: Promise<unknown> = Promise.resolve();
  let stopped = false;
  const tick = () => {
    if (stopped) {
      return;
    }
    running = runDueTasks(tasks).catch((error: unknown) => {
      // The database was unreachable: try again on the next tick.
      log.error("[scheduler] tick failed", error);
    });
  };
  // Not at the same instant on every instance of a deploy.
  const first = setTimeout(tick, 5000 + Math.random() * 10_000);
  const timer = setInterval(tick, tickMs);
  first.unref();
  timer.unref();
  return {
    async stop() {
      stopped = true;
      clearTimeout(first);
      clearInterval(timer);
      await running;
    },
  };
}
