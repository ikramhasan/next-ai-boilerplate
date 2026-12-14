/*
 * The Node.js server's startup (`src/server-startup.ts`: environment
 * validation, the workflow worker, the scheduler, shutdown), guarded.
 *
 * Next.js logs a failing instrumentation hook and keeps serving, here
 * without the worker or with an invalid environment. In production that is
 * worse than stopping: exit instead, so the container restarts, its
 * healthcheck is honest, and the cause is the last log line. Development
 * keeps Next.js's error overlay.
 */
try {
  await import("./server-startup");
} catch (error) {
  if (process.env.NODE_ENV === "production") {
    console.error("[startup] the server cannot start", error);
    process.exit(1);
  }
  throw error;
}

// A module (for the top-level await), with nothing to export.
export {};
