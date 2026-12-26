// Relative, not `@/`: the memory schema imports this file, and drizzle-kit
// loads schema files without tsconfig paths.
import { countOutputChars, estimateCharTokens } from "../credits/math";

/*
 * Limits of a user's saved memories, and the pure helpers that measure an
 * entry. Client-safe (no server code): the settings page counts with the
 * same functions the store enforces.
 */

/** Longest entry, in code points (Postgres `char_length`). */
export const MAX_MEMORY_ENTRY_CHARS = 500;

/** Most entries one user may keep. */
export const MAX_MEMORY_ENTRIES = 100;

/**
 * Most estimated tokens across all of a user's entries
 * (`estimateMemoryTokens`, summed): the snapshot is sent with every turn
 * that carries one, so its size is bounded by tokens, not entries.
 */
export const MAX_MEMORY_TOKENS = 2000;

/**
 * Estimated tokens of an entry, with the weighting used for stopped answers
 * (`estimateCharTokens`): ASCII at 3.5 characters a token, every other code
 * point one token, rounded up. Bengali comes out at about a token a
 * character, which is roughly what it costs.
 */
export function estimateMemoryTokens(text: string): number {
  const chars = { ascii: 0, other: 0 };
  countOutputChars(text, chars);
  return estimateCharTokens(chars);
}

/**
 * Characters nobody sees but the model reads: format characters (Unicode's
 * tag alphabet among them) and the variation selectors that can spell bytes.
 * Joiners stay (Bengali and emoji are spelled with them), and U+FE0F.
 */
const INVISIBLE =
  /(?![\u200c\u200d])\p{Cf}|[\ufe00-\ufe0e]|[\u{e0100}-\u{e01ef}]/gu;

/**
 * An entry as stored: trimmed, without invisible characters, and with every
 * run of whitespace and control characters made one space (entries are
 * single lines in the snapshot).
 */
export function normalizeMemoryContent(text: string): string {
  return text
    .replace(INVISIBLE, "")
    .replace(/[\s\p{Cc}]+/gu, " ")
    .trim();
}

/** Length in code points, as Postgres `char_length` counts it. */
export function memoryContentLength(text: string): number {
  return Array.from(text).length;
}
