import "server-only";
import { env } from "@/env";
import type { ConnectionSource } from "./types";

/*
 * Whether connections exist in this deployment. Read per call, never at
 * module load (AGENTS.md: `next build` loads modules without secrets).
 */

/** The feature is on: a Composio key is set or the mock is on. */
export function connectionsEnabled(): boolean {
  return connectionsMocked() || env.COMPOSIO_API_KEY !== undefined;
}

/** Calls go to the in-process fake (`mock-backend.ts`), key or not. */
export function connectionsMocked(): boolean {
  return env.COMPOSIO_MOCK;
}

/**
 * Whose rows this process reads and writes (`source` on every connections
 * table): the mock's never stand in for Composio's, nor the reverse.
 */
export function connectionsSource(): ConnectionSource {
  return connectionsMocked() ? "mock" : "composio";
}
