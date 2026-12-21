/*
 * pnpm db:check [<base commit>]
 *
 * Checks the migration journal (scripts/migration-policy.mts). Given the base
 * branch's commit, as CI does for a pull request, it also checks that every
 * migration the base has is unchanged here: its journal entry, its SQL and
 * its snapshot. New migrations go after the base's last one.
 *
 * Runs on plain Node (type stripping), so it imports nothing from `src/`.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  type JournalEntry,
  journalChangesFromBase,
  journalProblems,
} from "./migration-policy.mts";

const JOURNAL = "drizzle/meta/_journal.json";

function entriesOf(json: string): JournalEntry[] {
  return (JSON.parse(json) as { entries: JournalEntry[] }).entries;
}

const head = entriesOf(readFileSync(JOURNAL, "utf8"));
const problems = journalProblems(head);

for (const entry of head) {
  const sql = `drizzle/${entry.tag}.sql`;
  if (!existsSync(sql)) {
    problems.push(`${entry.tag}: ${sql} is missing.`);
  }
}

const base = process.argv[2];
if (base) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8" });
  // A base from before the first migration has no journal: nothing to keep.
  const baseHasJournal = git("ls-tree", "--name-only", base, "--", JOURNAL)
    .trim()
    .includes(JOURNAL);
  const baseEntries = baseHasJournal
    ? entriesOf(git("show", `${base}:${JOURNAL}`))
    : [];
  problems.push(...journalChangesFromBase(baseEntries, head));

  const baseFiles = baseEntries.flatMap((entry) => [
    `drizzle/${entry.tag}.sql`,
    `drizzle/meta/${String(entry.idx).padStart(4, "0")}_snapshot.json`,
  ]);
  // No paths would make `git diff` list every changed file.
  const changed =
    baseFiles.length === 0
      ? []
      : git("diff", "--name-only", base, "--", ...baseFiles)
          .split("\n")
          .filter(Boolean);
  for (const file of changed) {
    problems.push(
      `${file} belongs to a migration on the base branch and was changed. Revert it and write a new migration instead.`,
    );
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exitCode = 1;
} else {
  console.info(
    `Migrations OK: ${head.length} in order${base ? `, the base's ${base.slice(0, 12)} unchanged` : ""}.`,
  );
}
