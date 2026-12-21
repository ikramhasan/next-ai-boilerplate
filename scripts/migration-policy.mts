/*
 * Rules for the migration journal (drizzle/meta/_journal.json), checked by
 * `pnpm db:check` (scripts/check-migrations.mts) and the unit tests.
 *
 * scripts/db-migrate.mts records each applied migration by the journal's
 * `when` and its file's hash, and stops a deploy whose applied migration was
 * edited. These rules catch the same mistakes before merge:
 *
 * - entries are numbered 0, 1, 2, … and `when` strictly increases (two
 *   migrations with one `when` would be the same migration to the runner);
 * - against the base branch, the base's entries are an unchanged prefix:
 *   nothing applied anywhere is renumbered, renamed, re-dated or removed
 *   (the files' contents are compared by the script, with git).
 *
 * Pure, so the unit tests import it directly.
 */

export interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

/** Problems with one journal on its own. */
export function journalProblems(entries: readonly JournalEntry[]): string[] {
  const problems: string[] = [];
  for (const [position, entry] of entries.entries()) {
    if (entry.idx !== position) {
      problems.push(
        `${entry.tag}: idx is ${entry.idx}, expected ${position} (entries must be numbered in order).`,
      );
    }
    const previous = entries[position - 1];
    if (previous && entry.when <= previous.when) {
      problems.push(
        `${entry.tag}: "when" (${entry.when}) is not after ${previous.tag}'s (${previous.when}). Regenerate the migration on top of the base branch.`,
      );
    }
  }
  return problems;
}

/** Problems with a journal compared with the base branch's. */
export function journalChangesFromBase(
  base: readonly JournalEntry[],
  head: readonly JournalEntry[],
): string[] {
  const problems: string[] = [];
  for (const [position, entry] of base.entries()) {
    const now = head[position];
    if (!now) {
      problems.push(
        `${entry.tag} was removed. Applied migrations stay; add a new one that reverses it.`,
      );
      continue;
    }
    if (
      now.tag !== entry.tag ||
      now.when !== entry.when ||
      now.idx !== entry.idx
    ) {
      problems.push(
        `${entry.tag} changed in the journal (now ${now.tag}, when ${now.when}). Never rename, renumber or re-date a migration from the base branch: put new migrations after it.`,
      );
    }
  }
  return problems;
}
