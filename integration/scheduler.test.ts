import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { scheduledTask } from "@/db/schema/scheduled-task";
import {
  claimTask,
  runDueTasks,
  type ScheduledTaskDefinition,
} from "@/lib/scheduler/scheduler";

/*
 * The recurring-task scheduler against the real database: several
 * processes racing for one task run it once, the next run time survives a
 * restart, and a failure is retried sooner than a success.
 */

const names: string[] = [];

function task(
  run: ScheduledTaskDefinition["run"],
  overrides: Partial<ScheduledTaskDefinition> = {},
): ScheduledTaskDefinition {
  const name = `test-${crypto.randomUUID()}`;
  names.push(name);
  return {
    name,
    intervalMs: 60 * 60 * 1000,
    leaseMs: 15 * 60 * 1000,
    retryMs: 5 * 60 * 1000,
    run,
    ...overrides,
  };
}

async function rowOf(name: string) {
  const [row] = await db
    .select({
      nextInSeconds: sql<string>`extract(epoch from ${scheduledTask.nextRunAt} - now())`,
      leaseUntil: scheduledTask.leaseUntil,
      lastError: scheduledTask.lastError,
    })
    .from(scheduledTask)
    .where(eq(scheduledTask.name, name));
  return row;
}

// The scheduler logs every run; the tests check those lines instead of
// printing them.
let infoLog: ReturnType<typeof vi.spyOn>;
let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  infoLog = vi.spyOn(console, "info").mockImplementation(() => undefined);
  errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
  return () => {
    infoLog.mockRestore();
    errorLog.mockRestore();
  };
});

afterAll(async () => {
  await db.delete(scheduledTask).where(inArray(scheduledTask.name, names));
  await closeDb();
});

describe("scheduler", () => {
  it("runs a due task once however many processes race for it", async () => {
    let runs = 0;
    const cleanup = task(async () => {
      runs++;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return "done";
    });
    const results = await Promise.all(
      Array.from({ length: 5 }, () => runDueTasks([cleanup])),
    );
    expect(runs).toBe(1);
    expect(results.flat()).toEqual([cleanup.name]);
    expect(infoLog).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp(`^\\[scheduler\\] ${cleanup.name}: done`),
      ),
    );
  });

  it("is not due again until its interval passed, across restarts", async () => {
    const cleanup = task(async () => "done");
    expect(await runDueTasks([cleanup])).toEqual([cleanup.name]);
    // A fresh process (nothing in memory) finds it not due.
    expect(await claimTask(cleanup)).toBe(false);
    const row = await rowOf(cleanup.name);
    expect(Number(row?.nextInSeconds)).toBeGreaterThan(3500);
    expect(row?.leaseUntil).toBeNull();
    // Once due, it runs again.
    await db
      .update(scheduledTask)
      .set({ nextRunAt: sql`now() - interval '1 second'` })
      .where(eq(scheduledTask.name, cleanup.name));
    expect(await claimTask(cleanup)).toBe(true);
  });

  it("does not start a task another process holds", async () => {
    const cleanup = task(async () => "done");
    expect(await claimTask(cleanup)).toBe(true);
    expect(await claimTask(cleanup)).toBe(false);
    // The holder died: its lease expires and another process takes over.
    await db
      .update(scheduledTask)
      .set({ leaseUntil: sql`now() - interval '1 second'` })
      .where(eq(scheduledTask.name, cleanup.name));
    expect(await claimTask(cleanup)).toBe(true);
  });

  it("retries a failed run after the retry delay and keeps the error", async () => {
    const failing = task(async () => {
      throw new Error("bucket unreachable");
    });
    expect(await runDueTasks([failing])).toEqual([failing.name]);
    const row = await rowOf(failing.name);
    expect(row?.lastError).toBe("bucket unreachable");
    expect(errorLog).toHaveBeenCalledWith(
      `[scheduler] ${failing.name} failed`,
      expect.any(Error),
    );
    expect(Number(row?.nextInSeconds)).toBeGreaterThan(250);
    expect(Number(row?.nextInSeconds)).toBeLessThan(310);
  });
});
