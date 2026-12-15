/*
 * Limits of chat sharing. Client-safe constants: the share dialog shows
 * them, the server enforces them (`src/lib/sharing/owner.ts`).
 */

/** Invited addresses per chat. */
export const MAX_SHARE_RECIPIENTS = 50;

/** Addresses one invitation request may add. */
export const MAX_INVITES_PER_REQUEST = 20;

/**
 * Invitation emails one user may send per day (a fixed 24-hour window that
 * opens with the first invitation; see `consumeRateLimit`). Counted per
 * new address before anything is sent; a request over the limit sends
 * none and is not counted.
 */
export const SHARE_INVITES_PER_DAY = 100;
