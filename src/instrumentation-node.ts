import { registerTelemetry } from "ai";
import { getWorld } from "workflow/runtime";
import { closeDb } from "@/db/client";
import { env } from "@/env";
import { chatTelemetry } from "@/lib/ai/chat/telemetry";

/*
 * Node.js server startup: the durable chat turns' worker, the AI SDK
 * telemetry sink, and an orderly shutdown.
 *
 * The Postgres World runs its queue worker inside this process. On start it
 * also recovers runs that a crashed process left behind (after
 * WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS), which is what lets a chat turn
 * finish after a `kill -9`.
 */

if (env.WORKFLOW_TARGET_WORLD !== "@workflow/world-postgres") {
  // Without it the SDK falls back to its in-memory development World: runs
  // would not survive a restart and the crash-recovery guarantees are gone.
  throw new Error(
    "WORKFLOW_TARGET_WORLD must be @workflow/world-postgres (see .env.example).",
  );
}

const world = await getWorld();
await world.start?.();
registerTelemetry(chatTelemetry());
console.info("[workflow] Postgres World worker started");

let shuttingDown = false;

/**
 * WORKFLOW_POSTGRES_APPLICATION_MANAGED_SHUTDOWN=1 hands shutdown to us:
 * stop taking jobs and let running deliveries finish (the World aborts
 * stragglers after a few seconds; they are redelivered on the next start),
 * then close our own pool. Next.js drains HTTP requests and exits itself.
 */
async function shutdown(signal: string) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.info(`[workflow] ${signal}: stopping the worker`);
  try {
    await world.close?.();
  } catch (error) {
    console.error("[workflow] worker shutdown failed", error);
  }
  try {
    await closeDb();
  } catch (error) {
    console.error("[db] pool shutdown failed", error);
  }
}

process.once("SIGTERM", () => {
  shutdown("SIGTERM").catch(() => undefined);
});
process.once("SIGINT", () => {
  shutdown("SIGINT").catch(() => undefined);
});
