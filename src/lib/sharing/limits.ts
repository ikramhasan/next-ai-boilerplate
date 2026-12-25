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

/** Why someone reports a public link, in the order the form lists them. */
export const SHARE_REPORT_REASONS = [
  "harmful",
  "harassment",
  "sexual",
  "private",
  "scam",
  "other",
] as const;
export type ShareReportReason = (typeof SHARE_REPORT_REASONS)[number];

/** A report's optional note. */
export const MAX_REPORT_NOTE_CHARS = 500;

/**
 * Open reports kept per chat. One is enough for an admin to look; past this
 * a flood adds nothing (the reporter gets the same answer).
 */
export const MAX_OPEN_REPORTS_PER_CHAT = 20;

/**
 * Report attempts from one client address per window, counted before the
 * captcha is checked, so junk tokens cannot keep the server calling
 * Cloudflare.
 */
export const REPORT_ATTEMPTS_PER_CLIENT = { window: 60 * 60, max: 30 } as const;

/**
 * Attempts from everyone whose address the server cannot see, together
 * (`resolveClientIp`): only a bound on the calls to Cloudflare.
 */
export const REPORT_ATTEMPTS_UNKNOWN = { window: 60 * 60, max: 1000 } as const;

/** Reports from one client address per window. */
export const REPORTS_PER_CLIENT = { window: 60 * 60, max: 5 } as const;

/** Reports from everyone together per window (a flood, not a person). */
export const REPORTS_GLOBAL = { window: 60 * 60, max: 300 } as const;

/** "Shared by me" lists this many at first, and this many more each time. */
export const SHARED_BY_ME_STEP = 50;
