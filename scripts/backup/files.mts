/*
 * The app's files (attachments, avatars), copied beside the database backups.
 *
 * A file never changes under its key (src/lib/storage/keys.ts makes a new one
 * each time), so each is copied once, encrypted, under a name that says
 * nothing about it. Every database backup has a list of the files that
 * existed with it; a copy is removed only when no kept backup lists it.
 *
 * A file the live database refers to but the app's bucket has lost stays on
 * the lists, from one backup to the next, so its last copy never expires.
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
  /** Gone from the app's bucket; the copy is all that is left. */
  lost?: true;
}

export interface FileList {
  files: ListedFile[];
  /** Keys the database refers to that neither the bucket nor a copy has. */
  gone: string[];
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

/** Every file the database refers to, with its SHA-256 when it records it. */
export async function referencedFiles(
  client: pg.Client,
): Promise<Map<string, string | null>> {
  const { rows } = await client.query<{ key: string; hash: string | null }>(`
    select storage_key as key, content_hash as hash from public.attachment where status = 'ready'
    union all
    select thumbnail_key, null from public.attachment where status = 'ready' and thumbnail_key is not null
    union all
    select original_key, null from public.attachment where status = 'ready' and original_key is not null
    union all
    select avatar_key, null from public."user" where avatar_key is not null`);
  return new Map(rows.map(({ key, hash }) => [key, hash]));
}

/** Copy what is not copied yet. */
export async function copyFiles(
  app: Store,
  backup: Store,
  key: Buffer,
): Promise<{
  files: ListedFile[];
  copied: number;
  /** Every copy there was before, by its name. */
  copies: ReadonlySet<string>;
}> {
  const copies = new Set(
    (await backup.list("files/")).map((copy) => copy.key.slice(6)),
  );
  const files: ListedFile[] = [];
  let copied = 0;
  await each(await app.list(), async (file) => {
    const name = nameOf(key, file);
    if (!copies.has(name)) {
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
  return { files, copied, copies };
}

export interface EarlierList {
  list: FileList;
  /** Its backup passed its test, so its losses were reported. */
  verified: boolean;
}

/**
 * The list to store: what the bucket has, and the copies of what it lost.
 *
 * `inUse` are the files the database refers to: only those the dump's
 * snapshot referred to (stored before the bucket was read) and the live
 * database still does (not deleted by their owner meanwhile), or an upload
 * or a deletion during the backup would look like a loss.
 *
 * `earlier` yields the older lists, newest first, and is read only as far as
 * needed. `newlyLost` counts what the last verified backup did not report.
 */
export async function fileListOf(
  files: readonly ListedFile[],
  inUse: Iterable<string>,
  copies: ReadonlySet<string>,
  earlier: AsyncIterable<EarlierList>,
): Promise<{ list: FileList; newlyLost: number }> {
  const present = new Set(files.map(({ key }) => key));
  const missing = new Set([...inUse].filter((key) => !present.has(key)));
  if (missing.size === 0) {
    return { list: { files: [...files], gone: [] }, newlyLost: 0 };
  }
  const all = [...missing];
  const lost: ListedFile[] = [];
  const gone: string[] = [];
  let reported: Set<string> | undefined;
  for await (const { list, verified } of earlier) {
    for (const { key, size, name } of list.files) {
      if (copies.has(name) && missing.delete(key)) {
        lost.push({ key, size, name, lost: true });
      }
    }
    // That backup looked through the ones before it already.
    gone.push(...list.gone.filter((key) => missing.delete(key)));
    if (verified && !reported) {
      reported = new Set([
        ...list.gone,
        ...list.files.filter((file) => file.lost).map(({ key }) => key),
      ]);
    }
    if (missing.size === 0 && reported) {
      break;
    }
  }
  return {
    list: { files: [...files, ...lost], gone: [...gone, ...missing] },
    newlyLost: all.filter((key) => !reported?.has(key)).length,
  };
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
 * there, and a sample of those the database refers to opens to the very bytes
 * it recorded (its SHA-256). Returns how many were opened.
 */
export async function checkFiles(
  backup: Store,
  keys: readonly Buffer[],
  list: FileList,
  restored: pg.Client,
): Promise<number> {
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

  const referenced = await referencedFiles(restored);
  const checkable = list.files.flatMap((file) => {
    const hash = referenced.get(file.key);
    return hash === undefined ? [] : [{ file, hash }];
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
  return picked.length;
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
 * Remove copies no kept backup lists (`listed`: their names). Only ones older than the backups'
 * keeping time, so a copy being made by another run is never one of them.
 */
export async function pruneFiles(
  backup: Store,
  listed: ReadonlySet<string>,
  keepDays: number,
  now: Date,
): Promise<number> {
  const limit = now.getTime() - keepDays * DAY;
  const unused = (await backup.list("files/")).filter(
    ({ key, modified }) =>
      COPY.test(key) && !listed.has(key.slice(6)) && modified.getTime() < limit,
  );
  await each(unused, ({ key }) => backup.delete(key));
  return unused.length;
}
