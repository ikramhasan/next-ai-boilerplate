import { createWorld } from "@workflow/world-postgres";
import { registerTelemetry } from "ai";
import { setWorld } from "workflow/runtime";
import { closeDb } from "@/db/client";
import { env } from "@/env";
import { chatTelemetry } from "@/lib/ai/chat/telemetry";
import { closeAnalytics } from "@/lib/analytics/server";
import { installLogSink } from "@/lib/analytics/server-sink";
import { log } from "@/lib/log";
import { startScheduler } from "@/lib/scheduler/scheduler";
import { TASKS } from "@/lib/scheduler/tasks";
import { closeSyncListener } from "@/lib/sync/server/listener";
import { stopTranscriptions } from "@/lib/transcription/worker";
import { installedRequestGuard } from "@/request-guard/guard";

/*
 * Node.js server startup: the durable chat turns' worker, the AI SDK
 * telemetry sink, the recurring tasks (`src/lib/scheduler/`), and an
 * orderly shutdown.
 *
 * The Postgres World runs its queue worker inside this process. On start it
 * also recovers runs that a crashed process left behind (after
 * WORKFLOW_POSTGRES_JOB_LOCK_STALE_SECONDS), which is what lets a chat turn
 * finish after a `kill -9`.
 */

// First, so a failure further down is reported too.
installLogSink();

if (env.WORKFLOW_TARGET_WORLD !== "@workflow/world-postgres") {
  // Without it the SDK falls back to its in-memory development World: runs
  // would not survive a restart and the crash-recovery guarantees are gone.
  throw new Error(
    "WORKFLOW_TARGET_WORLD must be @workflow/world-postgres (see .env.example).",
  );
}

// The worker delivers to this server over loopback with the request
// guard's credential (src/request-guard/guard.ts); without the guard
// instrumentation-node.ts has already stopped the process.
const guard = installedRequestGuard();
if (!(guard && env.PORT)) {
  throw new Error("The request guard and PORT are required to start.");
}
guard.configureWorkflowDeliveries(env.PORT);

// Created here and handed to the SDK, rather than letting it import the
// package named in WORKFLOW_TARGET_WORLD at runtime: file tracing cannot
// see that import, so the standalone server (the Docker image) would not
// contain the package. It reads its WORKFLOW_POSTGRES_* settings itself.
const world = createWorld();
setWorld(world);
await world.start();
registerTelemetry(chatTelemetry());
log.info("[workflow] Postgres World worker started");
const scheduler = startScheduler(TASKS);

let shuttingDown = false;

/** Past this, exit anyway: inside Docker's and Compose's grace period. */
const SHUTDOWN_DEADLINE_MS = 20_000;

/**
 * An orderly stop on SIGTERM/SIGINT:
 *
 * 0. the local replicas' event streams and their listener
 *    (`src/lib/sync/server/listener.ts`): they never end by themselves for
 *    minutes, and their browsers reconnect to the next server;
 * 1. the scheduler, waiting for a task in progress, then the
 *    transcriptions this process works on, handed to the next server;
 * 2. the World (WORKFLOW_POSTGRES_APPLICATION_MANAGED_SHUTDOWN=1 hands this
 *    to us): it stops taking jobs, lets running deliveries finish and
 *    aborts the rest after about 5 seconds, unlocking them, so the next
 *    process to start picks them up at once;
 * 3. the app's pool;
 * 4. what analytics still holds, last, so the steps above are in it.
 *
 * The World delivers over HTTP to this same server, so the server must keep
 * accepting requests until step 2 is done. Next.js's own handler closes it
 * immediately, which is why production runs with NEXT_MANUAL_SIG_HANDLE=true
 * (the Dockerfile and `pnpm start` set it): Next.js then leaves the signal
 * to us, and we exit when done. Open chat streams end at that point; their
 * clients reconnect. In development Next.js keeps its handler and exits
 * itself.
 */
async function shutdown(signal: string) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  log.info(`[server] ${signal}: shutting down`);
  if (env.NEXT_MANUAL_SIG_HANDLE) {
    setTimeout(() => {
      log.error("[server] shutdown took too long, exiting");
      process.exit(1);
    }, SHUTDOWN_DEADLINE_MS).unref();
  }
  try {
    await closeSyncListener();
  } catch (error) {
    log.error("[sync] listener shutdown failed", error);
  }
  try {
    await scheduler.stop();
  } catch (error) {
    log.error("[scheduler] shutdown failed", error);
  }
  try {
    await stopTranscriptions();
  } catch (error) {
    log.error("[transcription] shutdown failed", error);
  }
  try {
    await world.close?.();
  } catch (error) {
    log.error("[workflow] worker shutdown failed", error);
  }
  try {
    await closeDb();
  } catch (error) {
    log.error("[db] pool shutdown failed", error);
  }
  log.info("[server] shutdown complete");
  await closeAnalytics().catch(() => undefined);
  if (env.NEXT_MANUAL_SIG_HANDLE) {
    process.exit(0);
  }
}

process.once("SIGTERM", () => {
  shutdown("SIGTERM").catch(() => undefined);
});
process.once("SIGINT", () => {
  shutdown("SIGINT").catch(() => undefined);
});
