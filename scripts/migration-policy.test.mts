import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  type JournalEntry,
  journalChangesFromBase,
  journalProblems,
} from "./migration-policy.mts";

const entry = (idx: number, when: number, tag = `000${idx}_m`) => ({
  idx,
  when,
  tag,
});

describe("journalProblems", () => {
  it("accepts the committed journal", () => {
    const journal = JSON.parse(
      readFileSync("drizzle/meta/_journal.json", "utf8"),
    ) as { entries: JournalEntry[] };
    expect(journalProblems(journal.entries)).toEqual([]);
  });

  it("accepts entries in order", () => {
    expect(journalProblems([entry(0, 10), entry(1, 20)])).toEqual([]);
  });

  it("refuses a gap or a repeat in the numbering", () => {
    expect(journalProblems([entry(0, 10), entry(2, 20)])).toHaveLength(1);
    expect(journalProblems([entry(0, 10), entry(0, 20)])).toHaveLength(1);
  });

  it("refuses a migration dated before or with the one it follows", () => {
    expect(journalProblems([entry(0, 20), entry(1, 10)])).toHaveLength(1);
    expect(journalProblems([entry(0, 20), entry(1, 20)])).toHaveLength(1);
  });
});

describe("journalChangesFromBase", () => {
  const base = [entry(0, 10), entry(1, 20)];

  it("accepts the base with new migrations after it", () => {
    expect(journalChangesFromBase(base, [...base, entry(2, 30)])).toEqual([]);
  });

  it("refuses a removed base migration", () => {
    expect(journalChangesFromBase(base, [entry(0, 10)])).toHaveLength(1);
  });

  it("refuses a renamed, re-dated or renumbered base migration", () => {
    expect(
      journalChangesFromBase(base, [entry(0, 10), entry(1, 20, "0001_other")]),
    ).toHaveLength(1);
    expect(
      journalChangesFromBase(base, [entry(0, 10), entry(1, 25)]),
    ).toHaveLength(1);
    expect(
      journalChangesFromBase(base, [entry(0, 10), entry(2, 30), entry(1, 20)]),
    ).toHaveLength(1);
  });
});
