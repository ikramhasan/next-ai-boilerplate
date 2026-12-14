/*
 * Runs once when a Next.js server process starts. This file is also compiled
 * for the Edge runtime, so the Node-only startup (the durable workflow worker,
 * telemetry, scheduler, shutdown) lives in modules that only Node imports.
 * `NEXT_RUNTIME` and `NEXT_PHASE` are set by Next.js itself, not by us (hence
 * `process.env`). `next build` also loads this file; the worker must not start
 * there (a Docker image build has no database).
 */
export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  ) {
    await import("./instrumentation-node");
  }
}
