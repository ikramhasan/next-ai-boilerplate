/*
 * What the backup job is told by its environment. It reads `process.env`
 * itself, like the other scripts of the `migrate` image: `src/env.ts` belongs
 * to the server, which knows nothing about backups.
 */

/** A problem the operator can act on: printed as one line, no stack. */
export class BackupError extends Error {}

export interface StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  prefix: string;
  forcePathStyle: boolean;
}

function read(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function required(name: string): string {
  const value = read(name);
  if (!value) {
    throw new BackupError(
      `${name} is not set (docs/deployment.md, "Backups").`,
    );
  }
  return value;
}

function flag(name: string, fallback: boolean): boolean {
  const value = read(name) ?? String(fallback);
  if (value !== "true" && value !== "false") {
    throw new BackupError(`${name} must be true or false.`);
  }
  return value === "true";
}

function whole(name: string, fallback: number): number {
  const value = Number(read(name) ?? fallback);
  if (!Number.isInteger(value) || value < 0) {
    throw new BackupError(`${name} must be a whole number.`);
  }
  return value;
}

/** The first encrypts; all of them open. */
export function encryptionKeys(): [Buffer, ...Buffer[]] {
  const [first, ...others] = required("BACKUP_ENCRYPTION_KEY")
    .split(",")
    .map((text) => {
      const key = Buffer.from(text.trim(), "base64");
      if (key.length !== 32) {
        throw new BackupError(
          "BACKUP_ENCRYPTION_KEY must be 32 bytes in base64: openssl rand -base64 32",
        );
      }
      return key;
    });
  return [first as Buffer, ...others];
}

function storage(name: string, prefix: string): StorageConfig {
  return {
    endpoint: required(`${name}_ENDPOINT`),
    region: read(`${name}_REGION`) ?? "auto",
    accessKeyId: required(`${name}_ACCESS_KEY_ID`),
    secretAccessKey: required(`${name}_SECRET_ACCESS_KEY`),
    bucket: required(`${name}_BUCKET`),
    prefix,
    forcePathStyle: flag(`${name}_FORCE_PATH_STYLE`, true),
  };
}

/** Where the app keeps its files. */
export function appStorage(): StorageConfig {
  return storage("S3", "");
}

/** Where backups go. */
export function backupStorage(): StorageConfig {
  const prefix = (read("BACKUP_S3_PREFIX") ?? "").replace(/^\/+|\/+$/g, "");
  const config = storage("BACKUP_S3", prefix && `${prefix}/`);
  if (config.bucket === read("S3_BUCKET")) {
    const same = read("S3_ENDPOINT");
    if (same && new URL(same).host === new URL(config.endpoint).host) {
      throw new BackupError(
        "BACKUP_S3_BUCKET is the app's own bucket: whatever destroys the files would destroy the backups. Use another one.",
      );
    }
  }
  return config;
}

export function settings() {
  const at = read("BACKUP_AT") ?? "03:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(at)) {
    throw new BackupError("BACKUP_AT must be a time in UTC, like 03:00.");
  }
  return {
    at,
    files: flag("BACKUP_FILES", true),
    keepDays: whole("BACKUP_KEEP_DAYS", 30),
    maxAgeHours: whole("BACKUP_MAX_AGE_HOURS", 26),
    heartbeatUrl: read("BACKUP_HEARTBEAT_URL"),
  };
}
