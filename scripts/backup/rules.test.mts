import { describe, expect, it } from "vitest";
import {
  type Backup,
  backupsIn,
  backupTime,
  expiredBackups,
  lastDue,
  msUntilNextRun,
  newBackupId,
  newestGood,
  retryHours,
  staleness,
  surplusUnverified,
} from "./rules.mts";

const now = new Date("2026-12-25T12:00:00Z");
const HOUR = 3_600_000;

function backup(daysAgo: number, verified = true): Backup {
  const taken = new Date(now.getTime() - daysAgo * 24 * HOUR);
  return { id: newBackupId(taken), bytes: 1, hasFiles: true, verified };
}

describe("backup ids", () => {
  it("say when the backup was taken", () => {
    const id = newBackupId(now);
    expect(id).toMatch(/^20261225T120000Z-[0-9a-f]{6}$/);
    expect(backupTime(id)).toEqual(now);
    expect(() => backupTime("../20261225T120000Z-abcdef")).toThrow();
  });

  it("are found in a listing, with what belongs to them, oldest first", () => {
    const [a, b] = ["20261224T030000Z-aaaaaa", "20261225T030000Z-bbbbbb"];
    const objects = [
      `db/${b}`,
      `db/${a}.verified`,
      `db/${a}`,
      `db/${a}.files`,
      "db/20261223T030000Z-cccccc.files",
      "db/notes.txt",
      "files/20261225T030000Z-dddddd",
    ].map((key) => ({ key, size: 5 }));
    expect(backupsIn(objects)).toEqual([
      { id: a, bytes: 5, hasFiles: true, verified: true },
      { id: b, bytes: 5, hasFiles: false, verified: false },
    ]);
  });
});

describe("expiry", () => {
  it("removes what is past its days, verified or not", () => {
    const old = [backup(40, false), backup(31)];
    const kept = Array.from({ length: 10 }, (_, day) => backup(9 - day));
    expect(expiredBackups([...old, ...kept], 30, now)).toEqual(old);
  });

  it("keeps the newest seven good ones however old they are", () => {
    const all = Array.from({ length: 10 }, (_, day) => backup(100 - day));
    expect(expiredBackups(all, 30, now)).toEqual(all.slice(0, 3));
    const failing = Array.from({ length: 10 }, (_, day) =>
      backup(50 - day, false),
    );
    expect(expiredBackups([...all, ...failing], 30, now)).toEqual([
      ...all.slice(0, 3),
      ...failing,
    ]);
  });

  it("keeps three of those that never passed, and every good one", () => {
    const bad = [9, 7, 5, 3, 1].map((days) => backup(days, false));
    const good = [backup(8), backup(2)];
    const all = [...bad, ...good].sort((a, b) => a.id.localeCompare(b.id));
    expect(surplusUnverified(all)).toEqual(bad.slice(0, 2));
    expect(surplusUnverified(bad.slice(0, 3))).toEqual([]);
    // Only the second has a list of files: it may name the only copy of one.
    const listless = bad.map((b, at) => ({ ...b, hasFiles: at === 1 }));
    expect(surplusUnverified(listless)).toEqual(listless.slice(0, 1));
  });

  it("does not take a backup from the future for the newest", () => {
    const [today, future] = [backup(0), backup(-400)];
    expect(newestGood([today, future], now)).toBe(today.id);
    expect(newestGood([backup(1, false)], now)).toBeUndefined();
  });

  it("removes nothing when told to keep everything", () => {
    expect(expiredBackups([backup(4000)], 0, now)).toEqual([]);
  });
});

describe("the schedule", () => {
  it("finds the last time a run was due", () => {
    expect(lastDue("03:00", now)).toEqual(new Date("2026-12-25T03:00:00Z"));
    expect(lastDue("12:00", now)).toEqual(now);
    expect(lastDue("12:01", now)).toEqual(new Date("2026-12-24T12:01:00Z"));
  });

  it("runs at once without a good backup, or after a missed one", () => {
    expect(msUntilNextRun(undefined, "03:00", now)).toBe(0);
    expect(msUntilNextRun("20261224T030005Z-aaaaaa", "03:00", now)).toBe(0);
    expect(msUntilNextRun("20261225T030005Z-aaaaaa", "03:00", now)).toBe(
      15 * HOUR,
    );
  });

  it("waits longer after each failure, up to eight hours", () => {
    expect([1, 2, 3, 4, 5, 50].map(retryHours)).toEqual([1, 2, 4, 8, 8, 8]);
  });

  it("says when the newest good backup is too old", () => {
    expect(staleness(undefined, 26, now)).toContain("no verified backup");
    expect(staleness("20261224T100000Z-aaaaaa", 26, now)).toBeNull();
    expect(staleness("20261224T030000Z-aaaaaa", 26, now)).toContain("33 hours");
  });
});
