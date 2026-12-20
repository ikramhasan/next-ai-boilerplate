/*
 * Waitlist limits (AGENTS.md "Waitlist"). Joining is open to anyone signed
 * out, so it is gated by the captcha and these per-address windows; the
 * global window caps what a botnet that solves captchas can add.
 */

/**
 * Attempts from one client address per window, counted before the captcha
 * is verified, so junk tokens cannot keep the server calling Cloudflare.
 */
export const WAITLIST_ATTEMPTS_PER_IP = { window: 60 * 60, max: 30 } as const;

/** Joins from one client address per window. */
export const WAITLIST_JOINS_PER_IP = { window: 60 * 60, max: 5 } as const;

/** Joins from everyone together per window (a flood, not a person). */
export const WAITLIST_JOINS_GLOBAL = { window: 60 * 60, max: 500 } as const;

/** Entries one admin action may invite at once (one page of the list). */
export const MAX_WAITLIST_INVITES_PER_ACTION = 100;
