/*
 * Every limit the chat enforces, in one place. Change them here.
 *
 * Request-level limits are checked by `POST /api/chat` before a run starts
 * (see `src/lib/ai/chat/start-turn.ts`); run-level limits bound what one run
 * can do once started.
 */

const USD = 1_000_000_000; // nano-dollars

/** New turns (submit, regenerate, approval) per user. */
export const TURN_RATE_LIMIT = { window: 60, max: 20 } as const;

/**
 * Recorded model spend per user per UTC day, in nano-dollars. Checked before
 * each run against `model_call` costs (an interrupted call counts with its
 * known input); a run already going may finish over it.
 */
export const DAILY_SPEND_CAP_NANO_USD = 10 * USD;

/**
 * Recorded model spend of all users together per UTC day: a circuit breaker.
 * Sign-ups are open, so many accounts multiply the per-user cap; past this,
 * every new turn is refused (`spend-limit`) until 00:00 UTC and the server
 * logs `[chat] global daily spend cap reached`. Set it from what you are
 * willing to lose in a day, and set a matching spend limit in the Anthropic
 * console too (docs/deployment.md).
 */
export const GLOBAL_DAILY_SPEND_CAP_NANO_USD = 250 * USD;

/** Runs streaming at once per user (across all chats). */
export const MAX_CONCURRENT_RUNS_PER_USER = 3;

/**
 * A run still marked running after this long is treated as dead when
 * counting concurrent runs (a run's own timeout is far shorter).
 */
export const STALE_RUN_MS = 60 * 60 * 1000;

/**
 * A claimed concurrency slot whose turn never recorded its run (the process
 * died while starting it) stops counting after this. Starting a turn takes
 * at most about 10 seconds (waiting for the chat's previous run to end).
 */
export const TURN_START_TTL_MS = 60 * 1000;

/** Characters of text in one user message. */
export const MAX_MESSAGE_CHARS = 100_000;

/** Parts in one user message. */
export const MAX_MESSAGE_PARTS = 40;

/**
 * Request body of `POST /api/chat`. Attachments are references, not bytes;
 * the largest legitimate body is an approval answer, which carries the
 * whole assistant message back.
 */
export const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024;

/** Agent steps (model calls) in one run, tool loops included. */
export const MAX_STEPS_PER_RUN = 8;

/**
 * `max_tokens` per model call. Streaming keeps long outputs safe, but a
 * ceiling bounds cost and a runaway answer; the models allow 128K.
 */
export const MAX_OUTPUT_TOKENS = 32_000;

/** Model call timeouts (milliseconds). */
export const RUN_TIMEOUTS = {
  /** All model calls of one run. */
  totalMs: 30 * 60 * 1000,
  /** One model call, retries included. */
  stepMs: 10 * 60 * 1000,
  /** Until a call's first chunk (long prompts take a while). */
  firstChunkMs: 3 * 60 * 1000,
  /** Silence between two chunks of a call. */
  chunkMs: 2 * 60 * 1000,
} as const;

/** Title generation (one cheap call after the first exchange). */
export const TITLE_MAX_OUTPUT_TOKENS = 400;
export const TITLE_MAX_CHARS = 80;

/**
 * Today's spend against the user's cap: `DAILY_SPEND_CAP_NANO_USD`, or the
 * override an admin set for them (`user_limit`; 0 means no spending).
 * Pure, for tests.
 */
export function isOverSpendCap(
  spentNanoUsd: number,
  capNanoUsd: number = DAILY_SPEND_CAP_NANO_USD,
): boolean {
  return spentNanoUsd >= capNanoUsd;
}

/** Everyone's spend today against the global breaker. Pure, for tests. */
export function isOverGlobalSpendCap(spentNanoUsd: number): boolean {
  return spentNanoUsd >= GLOBAL_DAILY_SPEND_CAP_NANO_USD;
}

/** Running runs against the concurrency cap. Pure, for tests. */
export function isOverConcurrencyCap(runningRuns: number): boolean {
  return runningRuns >= MAX_CONCURRENT_RUNS_PER_USER;
}

/** The start of the UTC day `now` falls in (the spend cap's window). */
export function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}
