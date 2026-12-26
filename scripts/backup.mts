/*
 * Back up the app, prove the backup by restoring it, and restore it for real
 * after a disaster. docs/deployment.md, "Backups", has the setup and the
 * steps of a recovery.
 *
 *   node scripts/backup.mts schedule           run every day (the compose service)
 *   node scripts/backup.mts run                back up, test the restore, remove old ones
 *   node scripts/backup.mts verify [id]        test the restore of a backup again
 *   node scripts/backup.mts list               what there is
 *   node scripts/backup.mts status             exit 1 when the newest good one is too old
 *   node scripts/backup.mts restore <id>       into the empty RESTORE_DATABASE_URL
 *   node scripts/backup.mts restore-files <id> the files the app's bucket lacks
 *   node scripts/backup.mts decrypt <id>       the plain pg_dump archive, on stdout
 *
 * What it can and cannot do to a database:
 *
 * - DATABASE_URL is only read: a read-only transaction, and `pg_dump`.
 * - A test restore goes into a Postgres server the script starts for it, in a
 *   new directory, without a network, and removes with that directory. It is
 *   never given a database URL.
 * - A real restore goes only where RESTORE_DATABASE_URL points (it has no
 *   default), only when that database is empty, and in one transaction that
 *   never drops or replaces anything.
 *
 * It ships in the `migrate` image (Dockerfile, scripts/bundle-migrate.mjs)
 * with the PostgreSQL programs it needs. Nothing readable is ever written
 * outside the test server's directory: the dump is encrypted as it streams.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import type pg from "pg";
import {
  appStorage,
  BackupError,
  backupStorage,
  encryptionKeys,
  required,
  settings,
} from "./backup/config.mts";
import {
  checkFiles,
  copyFiles,
  type FileList,
  fileListOf,
  pruneFiles,
  referencedFiles,
  restoreFiles,
} from "./backup/files.mts";
import {
  differences,
  fingerprint,
  type Manifest,
} from "./backup/fingerprint.mts";
import {
  assertEmpty,
  assertRoom,
  assertSameDatabase,
  assertServerVersion,
  cleanMessage,
  connect,
  databaseName,
  dump,
  lockMigrations,
  parseDatabaseUrl,
  restoreDump,
  type ServerShape,
  sweepTestDirectories,
  withThrowawayServer,
} from "./backup/postgres.mts";
import {
  type Backup,
  backupsIn,
  backupTime,
  expiredBackups,
  msUntilNextRun,
  newBackupId,
  newestGood,
  retryHours,
  staleness,
  surplusUnverified,
} from "./backup/rules.mts";
import { open, SealError, seal } from "./backup/seal.mts";
import { Store } from "./backup/storage.mts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MINUTE = 60_000;
/** A run that hangs is ended, so the next one gets its turn. */
const RUN_LIMIT_MS = 6 * 60 * MINUTE;
const EXIT_GRACE_MS = 20_000;

const stop = new AbortController();
const backupStore = () => new Store(backupStorage(), stop.signal);
const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

async function newestVerified(store: Store): Promise<string | undefined> {
  return newestGood(backupsIn(await store.list("db/")), new Date());
}

// --- Backing up --------------------------------------------------------------

async function describeSource(client: pg.Client, id: string) {
  const { rows } = await client.query<
    ServerShape & { version: string; bytes: string }
  >(`select pg_encoding_to_char(encoding) as encoding, datcollate as collate,
       datctype as ctype, datlocprovider as provider, datlocale as locale,
       current_setting('server_version') as version,
       pg_database_size(oid)::text as bytes
     from pg_database where datname = current_database()`);
  const [row] = rows;
  if (!row) {
    throw new BackupError("The database does not describe itself.");
  }
  const { rows: configured } = await client.query<{ setting: string }>(
    `select unnest(setconfig) as setting from pg_db_role_setting
     where setdatabase = (select oid from pg_database where datname = current_database())`,
  );
  const { rows: history } = await client.query<{ found: boolean }>(
    `select to_regclass('drizzle.__drizzle_migrations') is not null as found`,
  );
  const { rows: newest } = history[0]?.found
    ? await client.query<{ newest: string | null }>(
        "select max(created_at)::text as newest from drizzle.__drizzle_migrations",
      )
    : { rows: [] };
  const { bytes, ...server } = row;
  return {
    format: 1 as const,
    id,
    server,
    databaseBytes: Number(bytes),
    migration: newest[0]?.newest ?? null,
    release: process.env.APP_VERSION || null,
    settings: configured.map(({ setting }) => setting),
  };
}

/** Returns the files the backed up database refers to. */
async function backUpDatabase(store: Store, id: string): Promise<string[]> {
  const [key] = encryptionKeys();
  const live = parseDatabaseUrl("DATABASE_URL", required("DATABASE_URL"));
  const client = await connect(live);
  try {
    await assertServerVersion(client);
    await assertSameDatabase(client, live, stop.signal);
    await lockMigrations(client);
    await client.query("begin isolation level repeatable read read only");
    const { rows } = await client.query<{ snapshot: string }>(
      "select pg_export_snapshot() as snapshot",
    );
    const source = await describeSource(client, id);
    // Before the upload: without room for its test, a backup is of no use.
    await assertRoom(source.databaseBytes);
    const head: Manifest = {
      ...source,
      ...(await fingerprint(client)),
    };
    const files = [...(await referencedFiles(client)).keys()];
    // The transaction stays open until the dump is done: it is what keeps
    // the snapshot, and so makes both see the same moment.
    const bytes = await store.put(
      `db/${id}`,
      seal(dump(live, rows[0]?.snapshot ?? "", stop.signal), {
        key,
        context: `db:${id}`,
        head,
      }),
    );
    console.info(
      `[backup] ${id}: stored ${Object.keys(head.tables).length} tables, ${megabytes(bytes)} encrypted`,
    );
    return files;
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function* earlierLists(store: Store, id: string) {
  const backups = backupsIn(await store.list("db/"));
  for (const backup of backups.reverse()) {
    if (backup.id >= id) {
      continue;
    }
    try {
      const list = await openList(store, backup.id);
      if (list) {
        yield { list, verified: backup.verified };
      }
    } catch (error) {
      // An old list must not keep a new backup from being made.
      stop.signal.throwIfAborted();
      console.error(
        `[backup] ${backup.id}: its list of files was skipped: ${messageOf(error)}`,
      );
    }
  }
}

/** What the live database refers to now. */
async function filesInUse(): Promise<string[]> {
  const client = await connect(
    parseDatabaseUrl("DATABASE_URL", required("DATABASE_URL")),
  );
  try {
    await client.query("set default_transaction_read_only = on");
    return [...(await referencedFiles(client)).keys()];
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Returns how many files turned out to be lost since the last backup. */
async function backUpFiles(
  store: Store,
  id: string,
  dumped: readonly string[],
): Promise<number> {
  const [key] = encryptionKeys();
  const app = new Store(appStorage(), stop.signal);
  // After the dump: a file is stored before its row is, so every file the
  // dump refers to is there by now.
  const { files, copied, copies } = await copyFiles(app, store, key);
  const now = new Set(await filesInUse());
  const { list, newlyLost } = await fileListOf(
    files,
    dumped.filter((file) => now.has(file)),
    copies,
    earlierLists(store, id),
  );
  await store.put(
    `db/${id}.files`,
    seal([], { key, context: `list:${id}`, head: list }),
  );
  console.info(`[backup] ${id}: ${files.length} files, ${copied} of them new`);
  const kept = list.files.length - files.length;
  if (kept + list.gone.length > 0) {
    console.error(
      `[backup] ${id}: LOST FILES: the database refers to ${kept + list.gone.length} files the app's bucket does not have. ${kept} have a copy here, kept until they are put back (restore-files) or deleted in the app; ${list.gone.length} have none.`,
    );
  }
  return newlyLost;
}

// --- Reading a backup ----------------------------------------------------------

async function openBackup(store: Store, id: string) {
  // Also refuses anything that is not an id.
  backupTime(id);
  const stored = await store.get(`db/${id}`);
  if (!stored) {
    throw new BackupError(`There is no backup ${id}.`);
  }
  return await open<Manifest>(stored.body, {
    keys: encryptionKeys(),
    context: `db:${id}`,
  });
}

async function openList(store: Store, id: string): Promise<FileList | null> {
  const stored = await store.get(`db/${id}.files`);
  if (!stored) {
    return null;
  }
  const { head, body } = await open<FileList>(stored.body, {
    keys: encryptionKeys(),
    context: `list:${id}`,
  });
  await drain(body);
  return head;
}

async function drain(body: AsyncIterable<unknown>): Promise<void> {
  for await (const _ of body) {
    // Reading to the end is the check.
  }
}

/** Compare a restored database with what the backup says it holds. */
async function compare(client: pg.Client, manifest: Manifest): Promise<void> {
  await client.query("begin isolation level repeatable read read only");
  const problems = differences(manifest, await fingerprint(client));
  await client.query("rollback");
  if (problems.length > 0) {
    const shown = problems.slice(0, 20).map((problem) => `\n  - ${problem}`);
    throw new BackupError(
      `The restored database is not the one that was backed up (${problems.length} differences):${shown.join("")}`,
    );
  }
  const tables = Object.values(manifest.tables);
  const rows = tables.reduce((sum, table) => sum + Number(table.rows), 0);
  const kinds = Object.keys(manifest.definitions);
  const count = (kind: string) =>
    kinds.filter((name) => name.startsWith(`${kind} `)).length;
  console.info(
    `[backup] ${manifest.id}: restored and equal: ${tables.length} tables, ${rows} rows, ${count("trigger")} triggers, ${count("constraint")} constraints, ${count("index")} indexes, ${count("function")} functions${manifest.ledger ? ", the credit ledger" : ""}`,
  );
}

async function verify(store: Store, id: string): Promise<void> {
  const { head: manifest, body } = await openBackup(store, id);
  await withThrowawayServer(
    manifest.server,
    manifest.databaseBytes,
    stop.signal,
    async (connection) => {
      const client = await connect(connection);
      try {
        await assertEmpty(client, connection);
        await restoreDump(connection, body, stop.signal);
        // To the last byte: what pg_restore did not need must hold as well.
        await drain(body);
        await compare(client, manifest);
        const list = await openList(store, id);
        if (list) {
          const checked = await checkFiles(
            store,
            encryptionKeys(),
            list,
            client,
          );
          console.info(
            `[backup] ${id}: ${list.files.length} files present, ${checked} opened and equal`,
          );
        } else if (settings().files) {
          throw new BackupError(
            `${id} has no list of files: it is unfinished.`,
          );
        }
      } finally {
        await client.end().catch(() => undefined);
      }
    },
  );
  if ((await store.list(`db/${id}.verified`)).length > 0) {
    // Tested before. The store may not allow a second mark (object lock).
    return;
  }
  await store.put(
    `db/${id}.verified`,
    seal([], {
      key: encryptionKeys()[0],
      context: `verified:${id}`,
      head: { at: new Date().toISOString() },
    }),
  );
}

// --- Keeping -------------------------------------------------------------------

async function remove(store: Store, id: string): Promise<void> {
  await store.delete(`db/${id}.verified`);
  await store.delete(`db/${id}`);
  await store.delete(`db/${id}.files`);
}

/** Runs whatever happened to the last backups, unlike `prune`. */
async function removeSurplus(store: Store): Promise<void> {
  if (settings().keepDays === 0) {
    return;
  }
  for (const { id } of surplusUnverified(backupsIn(await store.list("db/")))) {
    await remove(store, id);
    console.info(`[backup] removed ${id}, which never passed its test`);
  }
}

async function prune(store: Store): Promise<void> {
  const { keepDays } = settings();
  if (keepDays === 0) {
    return;
  }
  const now = new Date();
  const backups = backupsIn(await store.list("db/"));
  const expired = new Set(expiredBackups(backups, keepDays, now));
  // Every list that stays must open before any file goes: one that cannot be
  // read could be the only one naming a file.
  // Only the names are kept: many lists of many files do not fit in memory.
  const listed = new Set<string>();
  for (const backup of backups) {
    if (!expired.has(backup)) {
      const list = await openList(store, backup.id).catch((error: unknown) => {
        throw new BackupError(
          `The new backup is good, but no old one was removed, as the list of files of ${backup.id} cannot be read: ${messageOf(error)}`,
        );
      });
      for (const { name } of list?.files ?? []) {
        listed.add(name);
      }
    }
  }
  for (const { id } of expired) {
    await remove(store, id);
  }
  const files = await pruneFiles(store, listed, keepDays, now);
  if (expired.size > 0 || files > 0) {
    console.info(
      `[backup] removed ${expired.size} backups past ${keepDays} days and ${files} files only they had`,
    );
  }
}

async function sendHeartbeat(url: string | undefined): Promise<void> {
  if (!url) {
    return;
  }
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch {
    // Not the address: knowing it is enough to fake a heartbeat.
    console.error("[backup] the backup is good, but the heartbeat failed");
  }
}

async function run(): Promise<void> {
  const { files, heartbeatUrl } = settings();
  const store = backupStore();
  await removeSurplus(store).catch((error: unknown) => {
    stop.signal.throwIfAborted();
    console.error(`[backup] old copies stay: ${messageOf(error)}`);
  });
  const id = newBackupId(new Date());
  const dumped = await backUpDatabase(store, id);
  const newlyLost = files ? await backUpFiles(store, id, dumped) : 0;
  await verify(store, id);
  await prune(store);
  console.info(`[backup] ${id}: done`);
  if (newlyLost > 0) {
    // The backup is good, the app's bucket is not: let the monitor tell.
    console.error(
      `[backup] ${newlyLost} files were lost since the last backup: no heartbeat this time`,
    );
    return;
  }
  await sendHeartbeat(heartbeatUrl);
}

/** One run in a process of its own, ended if it hangs. */
function runInChild(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), "run"],
      { stdio: "inherit" },
    );
    const end = () => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), EXIT_GRACE_MS + 5000).unref();
    };
    const limit = setTimeout(end, RUN_LIMIT_MS);
    stop.signal.addEventListener("abort", end, { once: true });
    child.once("close", (code) => {
      clearTimeout(limit);
      stop.signal.removeEventListener("abort", end);
      resolve(code === 0);
    });
  });
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      stop.signal.removeEventListener("abort", done);
      resolve();
    }
    stop.signal.addEventListener("abort", done, { once: true });
  });
}

async function schedule(): Promise<void> {
  // Anything missing ends the service at once, where a deploy sees it.
  const { at, files } = settings();
  encryptionKeys();
  parseDatabaseUrl("DATABASE_URL", required("DATABASE_URL"));
  const store = backupStore();
  if (files) {
    const [app, backup] = [appStorage(), backupStorage()];
    if (new URL(app.endpoint).host === new URL(backup.endpoint).host) {
      console.warn(
        "[backup] warning: the backups are at the same store as the app's files. What takes one may take both.",
      );
    }
  }
  await sweepTestDirectories();
  console.info(`[backup] every day at ${at} UTC`);
  let failures = 0;
  while (!stop.signal.aborted) {
    try {
      const wait = msUntilNextRun(await newestVerified(store), at, new Date());
      if (wait === 0 && !(await runInChild())) {
        throw new BackupError("The run failed.");
      }
      failures = 0;
      // Look again now and then rather than trusting one long timer.
      await pause(Math.min(Math.max(wait, 1000), 15 * MINUTE));
    } catch (error) {
      if (stop.signal.aborted) {
        break;
      }
      failures += 1;
      // A run that was killed could not clean up: its copy is readable.
      await sweepTestDirectories().catch((failure: unknown) => {
        console.error(
          `[backup] a readable copy is still in the work directory: ${messageOf(failure)}`,
        );
      });
      const hours = retryHours(failures);
      console.error(`[backup] ${messageOf(error)} Next try in ${hours} h.`);
      await pause(hours * 60 * MINUTE);
    }
  }
}

// --- Restoring for real ----------------------------------------------------------

async function chosen(store: Store, id: string): Promise<string> {
  if (id !== "latest") {
    return id;
  }
  const newest = await newestVerified(store);
  if (!newest) {
    throw new BackupError("There is no verified backup. Name one from `list`.");
  }
  return newest;
}

async function restore(wanted: string): Promise<void> {
  const target = parseDatabaseUrl(
    "RESTORE_DATABASE_URL",
    required("RESTORE_DATABASE_URL"),
  );
  const store = backupStore();
  const id = await chosen(store, wanted);
  const client = await connect(target);
  try {
    await assertServerVersion(client);
    await assertSameDatabase(client, target, stop.signal);
    // No migration job may fill the database between the check and the end.
    await lockMigrations(client);
    await assertEmpty(client, target);

    console.info(`[backup] ${id}: reading all of it once before using it`);
    const { head: manifest, body: whole } = await openBackup(store, id);
    await drain(whole);
    await assertEncoding(client, manifest);
    await assertEmpty(client, target);

    console.info(`[backup] ${id}: restoring into ${databaseName(target)}`);
    const { body } = await openBackup(store, id);
    await restoreDump(target, body, stop.signal);
    await compare(client, manifest);
    await client.query("analyze");
    if (manifest.settings.length > 0) {
      console.warn(
        `[backup] warning: set these on the database again, a dump leaves them out: ${manifest.settings.join(", ")}`,
      );
    }
    console.info(
      `[backup] ${id}: restored, as of ${backupTime(id).toISOString()}${manifest.release ? `, made by release ${manifest.release}` : ""}. Before starting the app: restore-files, a new SYNC_EPOCH, and the other steps in docs/deployment.md, "Recovering from a disaster".`,
    );
  } finally {
    await client.end().catch(() => undefined);
  }
}

async function assertEncoding(client: pg.Client, manifest: Manifest) {
  const { server } = await describeSource(client, manifest.id);
  if (server.encoding !== manifest.server.encoding) {
    throw new BackupError(
      `The database's encoding is ${server.encoding}, the backup's ${manifest.server.encoding}. Create it with the backup's.`,
    );
  }
  if (
    server.collate !== manifest.server.collate ||
    server.ctype !== manifest.server.ctype ||
    server.provider !== manifest.server.provider ||
    server.locale !== manifest.server.locale
  ) {
    console.warn(
      `[backup] warning: the database sorts text by ${server.collate}, the original by ${manifest.server.collate}`,
    );
  }
}

async function restoreMissingFiles(wanted: string): Promise<void> {
  const store = backupStore();
  const id = await chosen(store, wanted);
  backupTime(id);
  const list = await openList(store, id);
  if (!list) {
    throw new BackupError(`${id} was made without files.`);
  }
  const app = new Store(appStorage(), stop.signal);
  const { restored, present } = await restoreFiles(
    store,
    app,
    encryptionKeys(),
    list,
  );
  console.info(
    `[backup] ${id}: put back ${restored} files, ${present} were already there`,
  );
}

async function decrypt(wanted: string): Promise<void> {
  if (process.stdout.isTTY) {
    throw new BackupError(
      "This writes the readable database. Send it to a program or a file.",
    );
  }
  const store = backupStore();
  const { body } = await openBackup(store, await chosen(store, wanted));
  await pipeline(body, process.stdout);
}

// --- Looking -----------------------------------------------------------------------

async function list(): Promise<void> {
  const backups = backupsIn(await backupStore().list("db/"));
  const line = ({ id, bytes, hasFiles, verified }: Backup) =>
    `${id}\t${megabytes(bytes)}\t${hasFiles ? "with files" : "database only"}\t${verified ? "verified" : "NOT VERIFIED"}`;
  console.info(backups.map(line).join("\n") || "No backups.");
}

async function status(): Promise<void> {
  const { maxAgeHours } = settings();
  const newest = await newestVerified(backupStore());
  const problem = staleness(newest, maxAgeHours, new Date());
  if (problem) {
    throw new BackupError(problem);
  }
  console.info(`[backup] good: ${newest}`);
}

// --- The command -------------------------------------------------------------------

function messageOf(error: unknown): string {
  if (stop.signal.aborted) {
    return "Stopped.";
  }
  if (error instanceof BackupError || error instanceof SealError) {
    return error.message;
  }
  if (!(error instanceof Error)) {
    return "Unknown error.";
  }
  // From Postgres, Node or the storage client: its first line, cleaned.
  const code = "code" in error ? ` (${String(error.code)})` : "";
  const [first = ""] = error.message.split("\n");
  return `${cleanMessage(`error: ${error.name}: ${first}`).slice(7)}${code}`;
}

const USAGE = `Usage: node scripts/backup.mts <command>
  schedule             run every day at BACKUP_AT
  run                  back up, test the restore, remove old backups
  verify [id]          test the restore of a backup (default: the newest)
  list                 the backups there are
  status               exit 1 when the newest verified backup is too old
  restore <id>         into RESTORE_DATABASE_URL, which must be empty
  restore-files <id>   put back the files the app's bucket lacks
  decrypt <id>         write the plain pg_dump archive to stdout
An id comes from \`list\`; \`latest\` is the newest verified one.`;

async function verifyChosen(wanted?: string): Promise<void> {
  const store = backupStore();
  const id = wanted ?? backupsIn(await store.list("db/")).at(-1)?.id;
  if (!id) {
    throw new BackupError("There are no backups.");
  }
  await verify(store, await chosen(store, id));
}

const COMMANDS: Record<
  string,
  { run: (id: string) => Promise<void>; id: 0 | 1 }
> = {
  schedule: { run: schedule, id: 0 },
  run: { run, id: 0 },
  list: { run: list, id: 0 },
  status: { run: status, id: 0 },
  restore: { run: restore, id: 1 },
  "restore-files": { run: restoreMissingFiles, id: 1 },
  decrypt: { run: decrypt, id: 1 },
};

async function main(): Promise<void> {
  const [name = "", ...args] = process.argv.slice(2);
  // Local runs read .env.local like the app; real variables win over it.
  if (existsSync(path.join(ROOT, ".env.local"))) {
    process.loadEnvFile(path.join(ROOT, ".env.local"));
  }
  if (name === "verify" && args.length <= 1) {
    await verifyChosen(args[0]);
    return;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
  if (!command || args.length !== command.id) {
    throw new BackupError(USAGE);
  }
  await command.run(args[0] ?? "");
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    stop.abort(new BackupError("Stopped."));
    // Cleaning up takes a moment; it must not take for ever.
    setTimeout(() => process.exit(1), EXIT_GRACE_MS).unref();
  });
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(
      error instanceof BackupError && error.message === USAGE
        ? USAGE
        : `[backup] failed: ${messageOf(error)}`,
    );
    process.exit(1);
  });
