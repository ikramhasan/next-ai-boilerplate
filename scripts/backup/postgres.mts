/*
 * Talking to Postgres: where a URL points, the client programs, a throwaway
 * server for test restores, and the check that a database is empty.
 *
 * Passwords reach the client programs through their environment, never as an
 * argument (arguments are visible to every process on the machine).
 */
import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import pg from "pg";
import { BackupError } from "./config.mts";

/** The major version of the client programs, and so of the server. */
export const POSTGRES_MAJOR = 18;

export interface Connection {
  /** A host name, or the directory of a unix socket. */
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslmode: "disable" | "require" | "verify-full";
}

const SSL_MODES = ["disable", "require", "verify-full"] as const;

/**
 * Read a database URL. `pg` and libpq disagree about some parameters (libpq's
 * `dbname` and `hostaddr` win over the URL's own, `pg` ignores them), and a
 * check made on one database must never be followed by a restore into
 * another. So both get the same parsed parts, and a parameter that is not
 * understood is refused.
 */
export function parseDatabaseUrl(name: string, value: string): Connection {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // Never the value: it holds a password.
    throw new BackupError(`${name} is not a valid URL.`);
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) {
    throw new BackupError(`${name} must start with postgres://`);
  }
  for (const parameter of url.searchParams.keys()) {
    if (parameter !== "sslmode") {
      throw new BackupError(
        `${name} has the parameter "${parameter}". Only sslmode is understood here.`,
      );
    }
  }
  const sslmode = SSL_MODES.find(
    (mode) => mode === (url.searchParams.get("sslmode") ?? "disable"),
  );
  if (!sslmode) {
    throw new BackupError(
      `${name}: sslmode must be one of ${SSL_MODES.join(", ")}.`,
    );
  }
  const connection = {
    host: decodeURIComponent(url.hostname).replace(/^\[|\]$/g, ""),
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    sslmode,
  };
  if (!(connection.host && connection.database && connection.user)) {
    throw new BackupError(`${name} must name a user, a host and a database.`);
  }
  if (/[,/]/.test(connection.host)) {
    throw new BackupError(`${name} must name one host.`);
  }
  return connection;
}

/** Shown to the operator: never the password. */
export function databaseName(connection: Connection): string {
  return `${connection.database} on ${connection.host}:${connection.port}`;
}

export async function connect(connection: Connection): Promise<pg.Client> {
  const { sslmode, ...parts } = connection;
  const client = new pg.Client({
    ...parts,
    ssl:
      sslmode === "disable"
        ? false
        : { rejectUnauthorized: sslmode === "verify-full" },
    application_name: "app-backup",
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  });
  // A lost connection also fails the query in flight; without a listener it
  // would end the process before anything is cleaned up.
  client.on("error", () => undefined);
  await client.connect();
  return client;
}

function binary(name: string): string {
  const directories = [
    process.env.BACKUP_PG_BIN,
    `/usr/libexec/postgresql${POSTGRES_MAJOR}`,
    `/usr/lib/postgresql/${POSTGRES_MAJOR}/bin`,
    ...(process.env.PATH ?? "").split(":"),
  ];
  for (const directory of directories) {
    if (directory && existsSync(path.join(directory, name))) {
      return path.join(directory, name);
    }
  }
  throw new BackupError(
    `${name} (PostgreSQL ${POSTGRES_MAJOR}) is not installed. The migrate image has it.`,
  );
}

/** Only what the program needs: none of our secrets, no stray PG variables. */
function programEnv(connection: Connection): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "production",
    PATH: process.env.PATH,
    LC_ALL: "C",
    PGHOST: connection.host,
    PGPORT: String(connection.port),
    PGUSER: connection.user,
    PGDATABASE: connection.database,
    PGPASSWORD: connection.password,
    PGPASSFILE: "/dev/null",
    PGSERVICEFILE: "/dev/null",
    PGSSLMODE: connection.sslmode,
    ...(connection.sslmode === "verify-full"
      ? { PGSSLROOTCERT: "system" }
      : {}),
    PGCONNECT_TIMEOUT: "15",
    PGAPPNAME: "app-backup",
  };
}

/**
 * What Postgres said, fit for a log. Its messages can quote a row ("Key
 * (email)=(...)", "COPY message, line 3: ..."), so only the lines that say
 * what went wrong are kept, and a quoted text only when it looks like a name.
 */
export function cleanMessage(text: string): string {
  const kept: string[] = [];
  let quoting = false;
  for (const line of text.split("\n")) {
    if (/^(pg_\w+|psql|initdb): /.test(line)) {
      quoting = false;
    }
    if (
      /^\s*(DETAIL|CONTEXT|HINT|STATEMENT|QUERY|LINE \d+|Command was):/.test(
        line,
      )
    ) {
      // It and the lines after it, until a program speaks again.
      quoting = true;
    }
    if (!quoting && /\b(error|fatal|panic|warning)\b:/i.test(line)) {
      kept.push(
        line
          .replace(/"([^"]*)"/g, (quoted, inner: string) =>
            /^[\w.$-]{1,63}$/.test(inner) ? quoted : '"..."',
          )
          .slice(0, 300),
      );
    }
  }
  return kept.slice(0, 10).join("\n");
}

function exitOf(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => resolve(code));
  });
}

/** Start a client program. `finished` rejects unless it exits with 0. */
function start(
  name: string,
  args: string[],
  connection: Connection,
  signal: AbortSignal,
) {
  const child = spawn(binary(name), args, {
    env: programEnv(connection),
    stdio: ["pipe", "pipe", "pipe"],
    signal,
  });
  let errors = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    errors = (errors + text).slice(-20_000);
  });
  const finished = exitOf(child).then((code) => {
    if (code !== 0) {
      throw new BackupError(
        `${name} failed (exit ${code}). ${cleanMessage(errors)}`.trim(),
      );
    }
  });
  // Always awaited below, but maybe only after the other end failed first.
  finished.catch(() => undefined);
  return { child, finished };
}

/** `pg_dump` of one snapshot. The stream fails if the program does. */
export async function* dump(
  connection: Connection,
  snapshot: string,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array> {
  const { child, finished } = start(
    "pg_dump",
    [
      "--format=custom",
      "--no-password",
      "--lock-wait-timeout=60s",
      `--snapshot=${snapshot}`,
    ],
    connection,
    signal,
  );
  child.stdin.end();
  try {
    yield* child.stdout as AsyncIterable<Uint8Array>;
    await finished;
  } finally {
    child.kill();
  }
}

/**
 * Restore a dump in one transaction: everything, or nothing. Nothing is ever
 * dropped or replaced (no `--clean`), so an object that already exists fails
 * the restore and leaves the database as it was.
 */
export async function restoreDump(
  connection: Connection,
  source: AsyncIterable<Uint8Array>,
  signal: AbortSignal,
): Promise<void> {
  const name = connection.database.replace(/[\\']/g, "\\$&");
  const { child, finished } = start(
    "pg_restore",
    [
      "--single-transaction",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
      "--no-password",
      `--dbname=dbname='${name}'`,
    ],
    connection,
    signal,
  );
  child.stdout.resume();
  const input = child.stdin;
  let sourceError: unknown;
  async function* watched() {
    try {
      yield* source;
    } catch (error) {
      // End the program before its input ends: a dump whose encryption does
      // not hold must not be committed.
      sourceError = error;
      child.kill("SIGKILL");
      throw error;
    }
  }
  const fed = pipeline(watched(), input).catch(() => undefined);
  try {
    await finished;
  } catch (error) {
    await fed;
    throw sourceError ?? error;
  }
  await fed;
}

/** The server's major version must be the client programs'. */
export async function assertServerVersion(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ version: string }>(
    "select current_setting('server_version_num') as version",
  );
  const major = Math.floor(Number(rows[0]?.version) / 10_000);
  if (major !== POSTGRES_MAJOR) {
    throw new BackupError(
      `The server is PostgreSQL ${major}, the backup programs are ${POSTGRES_MAJOR}. Use the migrate image of the release that runs with this server.`,
    );
  }
}

/**
 * Prove that the client programs, given the same connection, reach the very
 * database `client` is connected to: they must see a lock it holds there.
 */
export async function assertSameDatabase(
  client: pg.Client,
  connection: Connection,
  signal: AbortSignal,
): Promise<void> {
  const [high, low] = [randomInt(2 ** 31), randomInt(2 ** 31)];
  await client.query("select pg_advisory_lock($1::int, $2::int)", [high, low]);
  try {
    const { child, finished } = start(
      "psql",
      [
        "--no-psqlrc",
        "--no-password",
        "--tuples-only",
        "--no-align",
        `--command=select count(*) from pg_locks where locktype = 'advisory' and granted and classid = ${high} and objid = ${low} and objsubid = 2 and database = (select oid from pg_database where datname = current_database())`,
      ],
      connection,
      signal,
    );
    child.stdin.end();
    let output = "";
    for await (const text of child.stdout.setEncoding("utf8")) {
      output += text;
    }
    await finished;
    if (output.trim() !== "1") {
      throw new BackupError(
        "The database programs reach another database than the one that was checked. Name the server by one fixed address.",
      );
    }
  } finally {
    await client
      .query("select pg_advisory_unlock($1::int, $2::int)", [high, low])
      .catch(() => undefined);
  }
}

/**
 * The lock the migration job holds (scripts/db-migrate.mts). With it, no
 * migration changes the schema between our look at it and the dump, and a
 * deploy waits for the dump instead of failing on its locks.
 */
export async function lockMigrations(client: pg.Client): Promise<void> {
  await client.query("set statement_timeout = '15min'");
  try {
    await client.query("select pg_advisory_lock(hashtext('app.db-migrate'))");
  } catch {
    throw new BackupError(
      "A migration or another backup has held the database for 15 minutes.",
    );
  }
  await client.query("set statement_timeout = 0");
}

/** What a database holds beyond a freshly created one; empty when nothing. */
export async function contentsOf(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ found: string }>(`
    with ours as (
      select oid, nspname from pg_catalog.pg_namespace
      where nspname !~ '^pg_' and nspname <> 'information_schema'
    )
    select 'schema ' || nspname as found from ours where nspname <> 'public'
    union all
    select 'table or view ' || n.nspname || '.' || c.relname
      from pg_catalog.pg_class c join ours n on n.oid = c.relnamespace
    union all
    select 'function ' || n.nspname || '.' || p.proname
      from pg_catalog.pg_proc p join ours n on n.oid = p.pronamespace
    union all
    select 'type ' || n.nspname || '.' || t.typname
      from pg_catalog.pg_type t join ours n on n.oid = t.typnamespace
    union all
    select 'operator ' || o.oprname
      from pg_catalog.pg_operator o join ours n on n.oid = o.oprnamespace
    union all
    select 'extension ' || extname from pg_catalog.pg_extension
      where extname <> 'plpgsql'
    union all
    select 'large object ' || oid from pg_catalog.pg_largeobject_metadata
    union all
    select 'event trigger ' || evtname from pg_catalog.pg_event_trigger
    union all
    select 'publication ' || pubname from pg_catalog.pg_publication
    limit 5`);
  return rows.map(({ found }) => found);
}

export async function assertEmpty(
  client: pg.Client,
  connection: Connection,
): Promise<void> {
  const found = await contentsOf(client);
  if (found.length > 0) {
    throw new BackupError(
      `Refused: ${databaseName(connection)} is not empty (${found.join(", ")}). A backup is only ever restored into an empty database. Create a new one.`,
    );
  }
}

// --- The throwaway server ----------------------------------------------------

const TEST_DIRECTORY = /^restore-test-[A-Za-z0-9]{6}$/;

function workDirectory(): string {
  return process.env.BACKUP_WORK_DIR || tmpdir();
}

/** When a process started, so a reused pid is not taken for the same one. */
async function startedAt(pid: number): Promise<string | null> {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] ?? null;
  } catch {
    return null;
  }
}

/**
 * Remove what a killed test restore left behind: it holds a readable copy of
 * the database. Only directories this script made (its name and its owner
 * file), and only when the process that made them is gone.
 */
export async function sweepTestDirectories(): Promise<void> {
  const root = workDirectory();
  for (const name of await readdir(root).catch(() => [])) {
    if (!TEST_DIRECTORY.test(name)) {
      continue;
    }
    const directory = path.join(root, name);
    // Gone since the listing, or another user's (a shared /tmp).
    const found = await stat(directory).catch(() => null);
    if (!found || found.uid !== process.getuid?.()) {
      continue;
    }
    const owner = await readFile(path.join(directory, "owner"), "utf8").catch(
      () => null,
    );
    const [pid, started] = owner?.split(" ") ?? [];
    const inUse =
      pid && started
        ? (await startedAt(Number(pid))) === started
        : // Made this very moment, or a removal that was cut off.
          Date.now() - found.mtimeMs < 10 * 60_000;
    if (inUse) {
      continue;
    }
    await stopOrphan(directory);
    await removeTestDirectory(directory);
    console.info("[backup] removed what an interrupted test restore left");
  }
}

/** The test server of a killed run, if it still runs in this directory. */
async function stopOrphan(directory: string): Promise<void> {
  const data = path.join(directory, "data");
  const file = await readFile(path.join(data, "postmaster.pid"), "utf8").catch(
    () => "",
  );
  const pid = Number(file.split("\n")[0]);
  if (!(pid > 1)) {
    return;
  }
  const command = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(
    () => "",
  );
  // The pid may be another process's by now.
  if (command.split("\0").includes(data)) {
    try {
      process.kill(pid, "SIGQUIT");
    } catch {
      // It ended by itself.
      return;
    }
    for (let tries = 0; tries < 50 && (await startedAt(pid)); tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

/** The readable copy first and the owner's mark last, so that a removal that
 * is cut off is finished by the next sweep. */
async function removeTestDirectory(directory: string): Promise<void> {
  const options = { recursive: true, force: true, maxRetries: 10 };
  await rm(path.join(directory, "data"), options);
  await rm(directory, options);
}

export interface ServerShape {
  encoding: string;
  collate: string;
  ctype: string;
  provider: string;
  locale: string | null;
}

const PROVIDERS: Record<string, string> = {
  b: "builtin",
  c: "libc",
  i: "icu",
};

/** A test restore must not fill the disk the live database may be on. */
export async function assertRoom(databaseBytes: number): Promise<void> {
  const directory = workDirectory();
  await mkdir(directory, { recursive: true });
  const disk = await statfs(directory);
  const free = disk.bavail * disk.bsize;
  const needed = databaseBytes * 2 + 1024 ** 3;
  if (free < needed) {
    const gigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1);
    throw new BackupError(
      `Not enough disk for a test restore: ${gigabytes(free)} GB free in ${directory}, ${gigabytes(needed)} GB needed.`,
    );
  }
}

/**
 * Run `use` against a Postgres server of our own: a new data directory, no
 * network, a socket only this user can reach. A test restore therefore has
 * no way to touch any other database, and cleaning up is removing the
 * directory made here.
 */
export async function withThrowawayServer<T>(
  shape: ServerShape,
  databaseBytes: number,
  signal: AbortSignal,
  use: (connection: Connection) => Promise<T>,
): Promise<T> {
  if (process.getuid?.() === 0) {
    throw new BackupError("Postgres does not run as root. Use another user.");
  }
  await sweepTestDirectories();
  await assertRoom(databaseBytes);
  const root = workDirectory();
  // mkdtemp: mode 0700.
  const directory = await mkdtemp(path.join(root, "restore-test-"));
  let server: ChildProcess | undefined;
  let gone: Promise<unknown> | undefined;
  try {
    await writeFile(
      path.join(directory, "owner"),
      `${process.pid} ${await startedAt(process.pid)}`,
    );
    const data = path.join(directory, "data");
    const connection: Connection = {
      host: directory,
      port: 5432,
      database: "postgres",
      user: "app",
      password: randomBytes(16).toString("hex"),
      sslmode: "disable",
    };
    const init = start(
      "initdb",
      [
        `--pgdata=${data}`,
        "--username=app",
        "--auth=trust",
        "--no-sync",
        `--encoding=${shape.encoding}`,
        `--lc-collate=${shape.collate}`,
        `--lc-ctype=${shape.ctype}`,
        "--lc-messages=C",
        `--locale-provider=${PROVIDERS[shape.provider] ?? "libc"}`,
        ...(shape.locale && shape.provider === "i"
          ? [`--icu-locale=${shape.locale}`]
          : []),
        ...(shape.locale && shape.provider === "b"
          ? [`--builtin-locale=${shape.locale}`]
          : []),
      ],
      connection,
      signal,
    );
    init.child.stdin.end();
    init.child.stdout.resume();
    await init.finished;

    const settings = {
      listen_addresses: "",
      unix_socket_directories: directory,
      unix_socket_permissions: "0700",
      // It is thrown away: speed over safety, and little memory.
      fsync: "off",
      full_page_writes: "off",
      synchronous_commit: "off",
      wal_level: "minimal",
      max_wal_senders: "0",
      autovacuum: "off",
      shared_buffers: "64MB",
      maintenance_work_mem: "128MB",
      max_parallel_maintenance_workers: "0",
      max_connections: "10",
      // Its log could quote rows.
      log_min_messages: "panic",
      log_min_error_statement: "panic",
    };
    server = spawn(
      binary("postgres"),
      [
        "-D",
        data,
        ...Object.entries(settings).flatMap(([name, value]) => [
          "-c",
          `${name}=${value}`,
        ]),
      ],
      { env: { NODE_ENV: "production", LC_ALL: "C" }, stdio: "ignore" },
    );
    gone = exitOf(server).catch(() => undefined);
    await waitForServer(connection, server, signal);
    return await use(connection);
  } finally {
    // SIGQUIT: stop at once, there is nothing to save.
    server?.kill("SIGQUIT");
    await gone;
    await removeTestDirectory(directory);
  }
}

async function waitForServer(
  connection: Connection,
  server: ChildProcess,
  signal: AbortSignal,
): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    if (server.exitCode !== null) {
      break;
    }
    try {
      const client = await connect(connection);
      await client.end();
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new BackupError("The throwaway Postgres server did not start.");
}
