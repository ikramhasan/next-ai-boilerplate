import { CATALOGUE_MAX_PAGE_SIZE, CATALOGUE_MAX_QUERY_CHARS } from "./limits";

/*
 * Pure helpers of the catalogue search. Client-safe.
 */

/** The search term as typed, trimmed, whitespace collapsed and capped. */
export function normaliseQuery(query: string | null | undefined): string {
  return (query ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CATALOGUE_MAX_QUERY_CHARS);
}

/**
 * A `LIKE`/`ILIKE` pattern matching `term` anywhere, with the wildcards
 * `%` and `_` (and the escape character itself) taken literally.
 */
export function containsPattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** A page size between 1 and the maximum; anything odd is the default. */
export function clampPageSize(pageSize: number | undefined, fallback = 24) {
  if (pageSize === undefined || !Number.isFinite(pageSize)) {
    return fallback;
  }
  return Math.min(CATALOGUE_MAX_PAGE_SIZE, Math.max(1, Math.floor(pageSize)));
}

/** How many pages `total` rows make (at least one, empty or not). */
export function pageCountOf(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** A 1-based page within `1..pageCount`; anything odd is the first. */
export function clampPage(page: number | undefined, pageCount: number) {
  if (page === undefined || !Number.isFinite(page)) {
    return 1;
  }
  return Math.min(Math.max(1, pageCount), Math.max(1, Math.floor(page)));
}
