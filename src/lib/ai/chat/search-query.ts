/*
 * The pure half of chat search (`search.ts` runs it): turning what the user
 * typed into a Postgres `tsquery`, and the snippet `ts_headline` returns
 * into segments the client renders as text (never as HTML). Client-safe.
 */

/** Longer input is cut, like the old title search. */
export const SEARCH_QUERY_MAX_LENGTH = 200;
/** Words beyond this are ignored: each one is another index lookup. */
const MAX_TERMS = 8;

/**
 * Marks `ts_headline` puts around matched words. Control characters, which
 * the search strips from the text before highlighting, so a message can
 * never fake a highlight.
 */
export const HIT_START = "\u0001";
export const HIT_END = "\u0002";

const MARKS = new RegExp(`[${HIT_START}${HIT_END}]`, "gu");
const HIT = new RegExp(`${HIT_START}([^${HIT_END}]*)${HIT_END}`, "gu");

export interface SnippetSegment {
  text: string;
  /** A word that matched the query. */
  hit: boolean;
}

export interface SearchSnippet {
  segments: SnippetSegment[];
  /** Text was cut before / after the snippet (show an ellipsis). */
  cutStart: boolean;
  cutEnd: boolean;
}

/** The message a search result points at (null: only the title matched). */
export interface SearchMatch {
  messageId: string;
  role: "user" | "assistant";
  snippet: SearchSnippet;
}

/**
 * A `to_tsquery('simple', ...)` input: every word must appear, each as a
 * prefix of a word ("migrat" finds "migrations"; the `simple` config does
 * not stem, so this is what makes partial words and typing in progress
 * work). Each word is quoted, so the user cannot write tsquery operators;
 * Postgres splits a quoted word the way it splits the indexed text
 * ("foo-bar", "don't" become phrases). One-character words match only
 * whole words: as prefixes they would match nearly everything.
 *
 * Null when nothing searchable is left (only punctuation, or empty).
 */
export function toTsQuery(query: string): string | null {
  const terms = query
    .slice(0, SEARCH_QUERY_MAX_LENGTH)
    .normalize("NFC")
    .split(/\s+/u)
    // A word Postgres would find no lexeme in only produces a notice.
    .filter((term) => /[\p{L}\p{N}]/u.test(term))
    .slice(0, MAX_TERMS);
  if (terms.length === 0) {
    return null;
  }
  return terms
    .map((term) => {
      const quoted = `'${term.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
      return [...term].length > 1 ? `${quoted}:*` : quoted;
    })
    .join(" & ");
}

/** Markdown that reads as noise in a one-line snippet. */
function plainText(text: string): string {
  return text
    .replace(/^[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d+\.[ \t]+)/gmu, "")
    .replace(/\*\*|__|`+|~~/g, "")
    .replace(/\s+/gu, " ");
}

/**
 * `ts_headline` output (matched words between `HIT_START` and `HIT_END`)
 * as plain-text segments, markdown markers and line breaks removed.
 */
export function parseHeadline(
  headline: string,
  { cutStart, cutEnd }: { cutStart: boolean; cutEnd: boolean },
): SearchSnippet {
  // Cleaned whole, so "line start" means a real one, not a segment's.
  const text = plainText(headline).trim();
  const segments: SnippetSegment[] = [];
  const push = (part: string, hit: boolean) => {
    // Stray marks (an unbalanced pair) are dropped, never shown.
    const clean = part.replace(MARKS, "");
    if (clean) {
      segments.push({ text: clean, hit });
    }
  };
  let at = 0;
  for (const match of text.matchAll(HIT)) {
    push(text.slice(at, match.index), false);
    push(match[1] ?? "", true);
    at = match.index + match[0].length;
  }
  push(text.slice(at), false);
  return { segments, cutStart, cutEnd };
}
