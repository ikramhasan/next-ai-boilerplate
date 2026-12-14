import { installedRequestGuard } from "./request-guard/guard";

/*
 * The Node.js server's startup (`src/server-startup.ts`: environment
 * validation, the workflow worker, the scheduler, shutdown), guarded.
 *
 * Next.js logs a failing instrumentation hook and keeps serving, here
 * without the worker or with an invalid environment. In production that is
 * worse than stopping: exit instead, so the container restarts, its
 * healthcheck is honest, and the cause is the last log line. Development
 * keeps Next.js's error overlay.
 *
 * One exception in every mode: without the request guard
 * (`src/request-guard/`) the workflow routes would be open to anyone who
 * can reach the port, so the server does not run at all.
 */
if (!installedRequestGuard()) {
  console.error(
    "[startup] the request guard is not loaded, refusing to serve. Start the server with `node --import=<path>/request-guard/preload.ts` (`pnpm dev`, `pnpm start` and the Docker image do).",
  );
  process.exit(1);
}

try {
  await import("./server-startup");
} catch (error) {
  if (process.env.NODE_ENV === "production") {
    console.error("[startup] the server cannot start", error);
    process.exit(1);
  }
  throw error;
}
