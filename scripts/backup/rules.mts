/*
 * The decisions of the backup job that need no database, storage or clock:
 * names, what is due, what may be deleted.
 */
import { randomBytes } from "node:crypto";
import { BackupError } from "./config.mts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Kept whatever their age, so a job that stopped never empties the store. */
const ALWAYS_KEEP = 7;

const ID = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-[0-9a-f]{6}$/;

/** `20261225T030000Z-1a2b3c`: when the backup was taken, in UTC. */
export function newBackupId(now: Date): string {
  const time = now.toISOString().replace(/[-:]|\.\d+/g, "");
  return `${time}-${randomBytes(3).toString("hex")}`;
}

export function backupTime(id: string): Date {
  const match = ID.exec(id);
  if (!match) {
    throw new BackupError(`"${id}" is not a backup id.`);
  }
  const [, year, month, day, hour, minute, second] = match;
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}

export interface Backup {
  id: string;
  bytes: number;
  /** The list of the files stored with it exists. */
  hasFiles: boolean;
  /** It was restored and compared, and held. */
  verified: boolean;
}

/** The backups in a listing of `db/`, oldest first. Other names are ignored. */
export function backupsIn(
  objects: readonly { key: string; size: number }[],
): Backup[] {
  const names = new Set(objects.map(({ key }) => key));
  return objects
    .filter(({ key }) => key.startsWith("db/") && ID.test(key.slice(3)))
    .map(({ key, size }) => ({
      id: key.slice(3),
      bytes: size,
      hasFiles: names.has(`${key}.files`),
      verified: names.has(`${key}.verified`),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** The newest good backup. One dated in the future (a clock was wrong) would
 * keep the schedule from running, so it does not count. */
export function newestGood(
  backups: readonly Backup[],
  now: Date,
): string | undefined {
  return backups.findLast(
    ({ id, verified }) =>
      verified && backupTime(id).getTime() <= now.getTime() + HOUR,
  )?.id;
}

/**
 * All but the newest three of the backups that never passed their test, and
 * the newest of them with a list of files (it may be the only one that names
 * a copy). A test that keeps failing must not fill the store.
 */
export function surplusUnverified(backups: readonly Backup[]): Backup[] {
  const failed = backups.filter(({ verified }) => !verified);
  const listing = failed.findLast(({ hasFiles }) => hasFiles);
  return failed.slice(0, -3).filter((backup) => backup !== listing);
}

/** Which backups are past `keepDays`; 0 keeps everything. */
export function expiredBackups(
  backups: readonly Backup[],
  keepDays: number,
  now: Date,
): Backup[] {
  if (keepDays === 0) {
    return [];
  }
  const limit = now.getTime() - keepDays * DAY;
  const verified = backups.filter((backup) => backup.verified);
  const kept = new Set(verified.slice(-ALWAYS_KEEP).map(({ id }) => id));
  return backups.filter(
    ({ id }) => !kept.has(id) && backupTime(id).getTime() < limit,
  );
}

/** The last time a daily run at `at` ("HH:MM", UTC) was due. */
export function lastDue(at: string, now: Date): Date {
  const [hours = 0, minutes = 0] = at.split(":").map(Number);
  const due = new Date(now);
  due.setUTCHours(hours, minutes, 0, 0);
  return due > now ? new Date(due.getTime() - DAY) : due;
}

/** How long until the next run: 0 when one is due already. */
export function msUntilNextRun(
  newestVerified: string | undefined,
  at: string,
  now: Date,
): number {
  const due = lastDue(at, now);
  if (!newestVerified || backupTime(newestVerified) < due) {
    return 0;
  }
  return due.getTime() + DAY - now.getTime();
}

/**
 * Hours until the next try after this many failures in a row: 1, 2, 4, then
 * 8. Each try may leave an unverified backup, which stays until it expires.
 */
export function retryHours(failures: number): number {
  return 2 ** Math.min(failures - 1, 3);
}

/** One sentence when the newest good backup is too old, else null. */
export function staleness(
  newestVerified: string | undefined,
  maxAgeHours: number,
  now: Date,
): string | null {
  if (!newestVerified) {
    return "There is no verified backup.";
  }
  const hours = (now.getTime() - backupTime(newestVerified).getTime()) / HOUR;
  return hours > maxAgeHours
    ? `The newest verified backup, ${newestVerified}, is ${Math.floor(hours)} hours old (limit ${maxAgeHours}).`
    : null;
}
