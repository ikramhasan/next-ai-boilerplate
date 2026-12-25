/*
 * The app's files (attachments, avatars), copied beside the database backups.
 *
 * A file never changes under its key (src/lib/storage/keys.ts makes a new one
 * each time), so each is copied once, encrypted, under a name that says
 * nothing about it. Every database backup has a list of the files that
 * existed with it; a copy is removed only when no kept backup lists it.
 */
import { createHash, createHmac } from "node:crypto";
import type pg from "pg";
import { BackupError } from "./config.mts";
import { open, seal } from "./seal.mts";
import type { Store, StoredObject } from "./storage.mts";

interface ListedFile {
  /** The key in the app's bucket. */
  key: string;
  size: number;
  /** The copy: `files/<name>`. */
  name: string;
}

export interface FileList {
  files: ListedFile[];
}

interface FileHead {
  contentType?: string;
  cacheControl?: string;
}

const COPY = /^files\/[0-9a-f]{64}$/;
const DAY = 86_400_000;
const context = (name: string) => `file:${name}`;

function nameOf(key: Buffer, file: StoredObject): string {
  return createHmac("sha256", key)
    .update(`${file.key}\0${file.size}\0${file.etag}`)
    .digest("hex");
}

/** Run `work` over the items, a few at a time. Stops at the first failure. */
async function each<T>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  let failed = false;
  const worker = async () => {
    for (let item = queue.shift(); item && !failed; item = queue.shift()) {
      try {
        await work(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  const results = await Promise.allSettled(Array.from({ length: 4 }, worker));
  const failure = results.find((result) => result.status === "rejected");
  if (failure) {
    throw failure.reason;
  }
}

/** Copy what is not copied yet. Returns the list to store with the backup. */
export async function copyFiles(
  app: Store,
  backup: Store,
  key: Buffer,
): Promise<{ list: FileList; copied: number }> {
  const existing = new Set((await backup.list("files/")).map((o) => o.key));
  const files: ListedFile[] = [];
  let copied = 0;
  await each(await app.list(), async (file) => {
    const name = nameOf(key, file);
    if (!existing.has(`files/${name}`)) {
      const source = await app.get(file.key);
      if (!source) {
        // Deleted by its owner since the listing.
        return;
      }
      const head: FileHead = {
        contentType: source.contentType,
        cacheControl: source.cacheControl,
      };
      await backup.put(
        `files/${name}`,
        seal(source.body, { key, context: context(name), head }),
      );
      copied += 1;
    }
    files.push({ key: file.key, size: file.size, name });
  });
  return { list: { files }, copied };
}

async function openCopy(
  backup: Store,
  keys: readonly Buffer[],
  file: ListedFile,
) {
  const stored = await backup.get(`files/${file.name}`);
  if (!stored) {
    throw new BackupError("A file's copy is missing from the backup.");
  }
  return await open<FileHead>(stored.body, {
    keys,
    context: context(file.name),
  });
}

/** Up to `count` of the items, picked at random. */
function sample<T>(items: readonly T[], count: number): T[] {
  const left = [...items];
  const picked: T[] = [];
  while (picked.length < count && left.length > 0) {
    picked.push(...left.splice(Math.floor(Math.random() * left.length), 1));
  }
  return picked;
}

/**
 * Check a backup's files against its restored database: every listed copy is
 * there, the database's files are listed, and a sample opens to the very
 * bytes the database recorded (its SHA-256).
 */
export async function checkFiles(
  backup: Store,
  keys: readonly Buffer[],
  list: FileList,
  restored: pg.Client,
): Promise<{ checked: number; warnings: string[] }> {
  const copies = new Map(
    (await backup.list("files/")).map(({ key, size }) => [key, size]),
  );
  const absent = list.files.filter(
    ({ name, size }) => (copies.get(`files/${name}`) ?? -1) <= size,
  );
  if (absent.length > 0) {
    throw new BackupError(
      `${absent.length} of ${list.files.length} files have no copy in the backup.`,
    );
  }

  const { rows } = await restored.query<{ key: string; hash: string | null }>(`
    select storage_key as key, content_hash as hash from public.attachment where status = 'ready'
    union all
    select thumbnail_key, null from public.attachment where status = 'ready' and thumbnail_key is not null
    union all
    select original_key, null from public.attachment where status = 'ready' and original_key is not null
    union all
    select avatar_key, null from public."user" where avatar_key is not null`);
  const listed = new Map(list.files.map((file) => [file.key, file]));
  const missing = rows.filter(({ key }) => !listed.has(key)).length;
  const warnings: string[] = [];
  if (missing > 0 && missing === rows.length) {
    throw new BackupError(
      `None of the ${missing} files the database refers to are in the app's bucket. Is S3_BUCKET right?`,
    );
  }
  if (missing > 0) {
    warnings.push(
      `${missing} of the ${rows.length} files the database refers to were not in the app's bucket (deleted while the backup ran, or lost).`,
    );
  }

  const checkable = rows.flatMap(({ key, hash }) => {
    const file = listed.get(key);
    return file ? [{ file, hash }] : [];
  });
  const picked = sample(checkable, 25);
  await each(picked, async ({ file, hash }) => {
    const { body } = await openCopy(backup, keys, file);
    const digest = createHash("sha256");
    let size = 0;
    for await (const piece of body) {
      digest.update(piece);
      size += piece.length;
    }
    if (size !== file.size || (hash && digest.digest("hex") !== hash)) {
      throw new BackupError("A file's copy is not the file it was made from.");
    }
  });
  return { checked: picked.length, warnings };
}

/** Put back the files the app's bucket lacks. Never replaces or deletes. */
export async function restoreFiles(
  backup: Store,
  app: Store,
  keys: readonly Buffer[],
  list: FileList,
): Promise<{ restored: number; present: number }> {
  const present = new Set((await app.list()).map(({ key }) => key));
  const wanted = list.files.filter(({ key }) => !present.has(key));
  await each(wanted, async (file) => {
    const { head, body } = await openCopy(backup, keys, file);
    await app.put(file.key, body, head);
  });
  return {
    restored: wanted.length,
    present: list.files.length - wanted.length,
  };
}

/**
 * Remove copies no kept backup lists. Only ones older than the backups'
 * keeping time, so a copy being made by another run is never one of them.
 */
export async function pruneFiles(
  backup: Store,
  lists: readonly FileList[],
  keepDays: number,
  now: Date,
): Promise<number> {
  const listed = new Set(
    lists.flatMap(({ files }) => files.map(({ name }) => `files/${name}`)),
  );
  const limit = now.getTime() - keepDays * DAY;
  const unused = (await backup.list("files/")).filter(
    ({ key, modified }) =>
      COPY.test(key) && !listed.has(key) && modified.getTime() < limit,
  );
  await each(unused, ({ key }) => backup.delete(key));
  return unused.length;
}
