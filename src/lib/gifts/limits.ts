/* Gift code bounds (AGENTS.md "Gift codes"). Client-safe, no imports. */

/** Whole credits one person may get from one gift ($100). */
export const MAX_GIFT_CREDITS = 10_000;

/** Whole credits one gift may give away in all ($10,000). */
export const MAX_GIFT_TOTAL_CREDITS = 1_000_000;

/** People who may share one code. */
export const MAX_GIFT_PEOPLE = 100_000;

/** Single-use codes made at once. */
export const MAX_GIFT_CODES = 500;

export const MAX_GIFT_NAME_CHARS = 100;

/** Codes one account may try. */
export const GIFT_ATTEMPTS_PER_USER = { window: 60 * 60, max: 10 };

/**
 * Codes one client address may look up or try, whatever its accounts. A room
 * full of people behind one address stays under it (each takes about four);
 * the code's length, not this, is what makes guessing hopeless.
 */
export const GIFT_LOOKUPS_PER_IP = { window: 60, max: 600 };
