/*
 * Every limit the chat and dictation enforce, in one place. Change them here.
 *
 * Request-level limits are checked by `POST /api/chat` before a run starts
 * (see `src/lib/ai/chat/start-turn.ts`); run-level limits bound what one run
 * can do once started.
 */

const USD = 1_000_000_000; // nano-dollars

/** New turns (submit, regenerate, approval) per user. */
export const TURN_RATE_LIMIT = { window: 60, max: 20 } as const;

/**
 * Edits of the chat list (rename, pin, archive, delete, branch switch), per
 * user: the local replica's queued edits (`src/lib/sync/server/mutations.ts`).
 */
export const CHAT_EDIT_RATE_LIMIT = { window: 60, max: 120 } as const;

/** Chats branched off per user (each copies a conversation). */
export const CHAT_BRANCH_RATE_LIMIT = { window: 60, max: 10 } as const;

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

/**
 * Characters of text in one user message (about 65,000 tokens of English).
 * Not the model's limit: Postgres refuses a search vector over 1 MB
 * (`message_text_search_idx`), and with it the message. At this length even
 * text made only of different Bengali or Chinese words still fits; at
 * 400,000 it does not. Longer text goes in as a file.
 */
export const MAX_MESSAGE_CHARS = 250_000;

/** Parts in one user message. */
export const MAX_MESSAGE_PARTS = 40;

/**
 * Request body of `POST /api/chat`. Attachments are references, not bytes;
 * the largest legitimate body is a message at `MAX_MESSAGE_CHARS`. An
 * approval or answers send only themselves (`partsToSend`).
 */
export const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024;

/**
 * Agent steps (model calls) in one run, tool loops included. A guard
 * against a loop nobody is watching, not a budget (credits are that): far
 * above what real work takes. Every step sends the whole conversation
 * again, admins have no credit limit, and a conversation is compacted only
 * between turns. A run that hits it ends after its last tool results, and
 * the composer says it paused and offers to continue (`cutShortOf`). An
 * approval, answers or continuing start a new run with a fresh count.
 */
export const MAX_STEPS_PER_RUN = 100;

/**
 * The share of the model's context window at which a run pauses like at the
 * step limit: its next turn compacts the conversation. Room above it for
 * one step's tool results and the summary call.
 */
export const RUN_MAX_WINDOW_SHARE = 0.8;

/**
 * Web lookups (`searchWeb` and `readWebPage` together) in one run. Each is
 * a provider request (charged at its `TOOL_PRICES` price, 0 for TinyFish)
 * and adds to the context; past this the tool tells the model to answer
 * with what it has.
 */
export const MAX_WEB_CALLS_PER_RUN = 15;

/** TinyFish request timeouts (milliseconds), one attempt each. */
export const WEB_TIMEOUTS = {
  searchMs: 30_000,
  /** TinyFish loads the page in a browser: give it longer. */
  readMs: 45_000,
} as const;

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

/*
 * Credits (`src/lib/credits/`). Users see only credits, never dollars.
 * 1 credit = $0.01 of marked-up price, stored as integer micro-credits
 * (1 credit = 1,000,000 micro-credits), so one micro-credit is 10 nano-USD.
 */

/** What one credit is worth, in nano-USD of marked-up price ($0.01). */
export const CREDIT_VALUE_NANO_USD = USD / 100;

/** Micro-credits per credit: credits are stored as integers of these. */
export const MICRO_CREDITS_PER_CREDIT = 1_000_000;

/**
 * Markup on the provider's cost, in basis points (7500 = 75%), unless an
 * admin set another one (`app_setting.credit_markup_bps`).
 */
export const DEFAULT_CREDIT_MARKUP_BPS = 7500;

/** The highest markup an admin may set (1000%). */
export const MAX_CREDIT_MARKUP_BPS = 100_000;

/**
 * Credits every account gets once, unless an admin set another amount
 * (`app_setting.signup_credit_micros`).
 */
export const DEFAULT_SIGNUP_CREDIT_MICROS = 500 * MICRO_CREDITS_PER_CREDIT;

/** The largest sign-up grant an admin may set, in whole credits ($1,000). */
export const MAX_SIGNUP_CREDITS = 100_000;

/**
 * The largest single adjustment of one user's credits an admin may make,
 * either way, in whole credits ($10,000).
 */
export const MAX_CREDIT_ADJUSTMENT_CREDITS = 1_000_000;

/*
 * The output of a call cut off before the provider reported usage (the stop
 * button, a stream error) is estimated (`estimateStoppedOutputTokens` in
 * `src/lib/credits/math.ts`) as the larger of a character estimate and a
 * time estimate, capped at the call's `max_tokens`. The time estimate
 * exists because thinking is requested `display: "summarized"`: Anthropic
 * bills every thinking token while only a summary streams, so the
 * characters seen undercount.
 */

/** ASCII characters per output token in the character estimate (each
 * non-ASCII code point counts as a whole token). */
export const ESTIMATED_CHARS_PER_OUTPUT_TOKEN = 3.5;

/**
 * Output tokens per second in the time estimate, applied from the
 * response's start to the cut (to the last part received, when the call
 * timed out: the silence is not charged). A conservative guess at the models' output
 * speed: tune it per project against the Anthropic console (output tokens
 * of finished calls over their streaming time). Too low undercharges a
 * stopped answer; too high overcharges it.
 */
export const ESTIMATED_OUTPUT_TOKENS_PER_SECOND = 60;

/*
 * Voice dictation (`src/lib/dictation/`, `POST /api/dictation/sessions`).
 * The browser streams audio to Soniox with a short-lived key; the server
 * meters each session as one `model_call` row (purpose `dictation`),
 * charged by its server-measured wall-clock time because Soniox bills the
 * full stream duration, not only the audio processed.
 */

/**
 * The longest one dictation session may run, in seconds. Soniox drops the
 * stream at this length (`max_session_duration_seconds` on the key), and it
 * is what a session reserves when it starts: a session whose end never
 * arrives is charged all of it.
 */
export const DICTATION_MAX_SESSION_SECONDS = 600;

/** Dictation sessions started per user. */
export const DICTATION_START_RATE_LIMIT = { window: 60, max: 10 } as const;

/**
 * The same over a day. A session is charged until the browser says it ended,
 * but its key can still open one full stream shortly after: this bounds what
 * someone who ends every session at once can stream unpaid.
 */
export const DICTATION_DAILY_START_LIMIT = {
  window: 24 * 60 * 60,
  max: 200,
} as const;

/**
 * Soniox's list price for real-time transcription, in nano-dollars per hour
 * of stream ($0.12: about $0.06 of audio tokens and $0.06 of text tokens;
 * docs.soniox.com, checked 2026-12-15). Soniox reports no per-session cost,
 * so this is what a session's `cost_nano_usd` is computed from.
 */
export const DICTATION_PRICE_NANO_USD_PER_HOUR = (12 * USD) / 100;

/** The Soniox model the browser asks for (`model` in its start message). */
export const DICTATION_MODEL = "stt-rt-v6";

/**
 * The model id a dictation row records (`requested_model_id`,
 * `served_model_id`): prefixed with the provider, so the admin's "By model"
 * table never confuses it with a Claude model.
 */
export const DICTATION_MODEL_ID = `soniox/${DICTATION_MODEL}`;

/*
 * Transcription of attached audio and video (`src/lib/transcription/`):
 * Soniox's file API, one `model_call` row (purpose `transcription`) per
 * recording, charged by its length.
 */

/** The Soniox model for files. */
export const TRANSCRIPTION_MODEL = "stt-async-v6";

/** The model id a transcription's row records, like `DICTATION_MODEL_ID`. */
export const TRANSCRIPTION_MODEL_ID = `soniox/${TRANSCRIPTION_MODEL}`;

/**
 * Soniox's list price for file transcription, in nano-dollars per hour of
 * audio ($0.10: about $0.045 of audio tokens and $0.05 of text tokens;
 * soniox.com/pricing, checked 2026-12-25). A finished job reports its
 * audio's length and no cost, so this is what `cost_nano_usd` is computed
 * from.
 */
export const TRANSCRIPTION_PRICE_NANO_USD_PER_HOUR = (10 * USD) / 100;

/**
 * The longest file Soniox takes, in seconds (300 minutes, fixed): what is
 * reserved for a recording that does not say how long it is.
 */
export const TRANSCRIPTION_PROVIDER_MAX_SECONDS = 300 * 60;

/*
 * Compaction (`src/lib/ai/chat/compaction.ts`): when a conversation grows
 * past the threshold, the turn first has Claude summarize everything before
 * the new message, and the model reads the summary in its place from then
 * on. Well before the 1M window: answers get worse and every turn re-reads
 * the whole context (Claude Code compacts near 400K on 1M models too).
 */

/** Tokens of context at which a new turn compacts first. */
export const COMPACTION_THRESHOLD_TOKENS = 400_000;

/**
 * The share of the model's context window the threshold never exceeds: the
 * summary call itself must still fit.
 */
export const COMPACTION_MAX_WINDOW_SHARE = 0.9;

/**
 * How long a summary call may take (milliseconds). It reads the whole
 * conversation and sends the summary in one piece at the end.
 */
export const COMPACTION_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * After a summary that came back empty (a refusal, a tool call instead),
 * the next attempt waits until the context has grown this much more, so a
 * chat does not pay for a failing summary on every turn.
 */
export const COMPACTION_RETRY_GROWTH_TOKENS = 50_000;

/**
 * Tokens of context below which "Compact now" is not offered: the system
 * prompt and tools stay whatever is summarized, so a short chat would pay
 * for a summary that saves next to nothing.
 */
export const COMPACT_NOW_MIN_TOKENS = 30_000;

/**
 * A conversation's prompt cache counts as alive this long after its last
 * answer was saved (Anthropic's default lifetime is 5 minutes from a
 * request's start). Only then does a summary call read and extend it.
 */
export const PROMPT_CACHE_WARM_MS = 4 * 60 * 1000;

/** Title generation (one cheap call after the first exchange). */
export const TITLE_MAX_OUTPUT_TOKENS = 400;
export const TITLE_MAX_CHARS = 80;

/** Running runs against the concurrency cap. Pure, for tests. */
export function isOverConcurrencyCap(runningRuns: number): boolean {
  return runningRuns >= MAX_CONCURRENT_RUNS_PER_USER;
}

/** The start of the UTC day `now` falls in (the admin's "today"). */
export function utcDayStart(now: Date): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}
