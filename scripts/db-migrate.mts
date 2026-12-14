/*
 * Bring a database's schema up to date: the app's migrations (`drizzle/`,
 * written by `pnpm db:generate`), then the Workflow SDK's tables (its own
 * `bootstrap`, which keeps them in the `workflow` and `graphile_worker`
 * schemas).
 *
 *   pnpm db:migrate              apply what is missing (idempotent)
 *   pnpm db:migrate --app-only   skip the workflow tables
 *   pnpm db:baseline             once, for a database created by `db:push`
 *                                before migrations existed (see below)
 *
 * In the production image: `node scripts/db-migrate.mts` (docs/deployment.md).
 *
 * - The whole job holds a session advisory lock: jobs started together (two
 *   deploys, two hosts) run one after another, and the later ones find
 *   nothing left to do. Every pending app migration runs in one
 *   transaction; a failure rolls them all back.
 * - Applied migrations are recorded exactly like drizzle-kit records them
 *   (`drizzle.__drizzle_migrations`: the file's SHA-256 and the journal's
 *   `when`), so `drizzle-kit migrate` and this script agree. A migration
 *   whose file changed after it was applied stops the run: write a new
 *   migration instead of editing an applied one.
 * - It depends only on `pg` and reads only DATABASE_URL and
 *   WORKFLOW_POSTGRES_URL, so a migration container needs no other secret
 *   (which is why it reads `process.env` instead of `src/env.ts`).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATIONS = path.join(ROOT, "drizzle");
const TABLE = `"drizzle"."__drizzle_migrations"`;
const LOCK = "app.schema-migrations";
const JOB_LOCK = "app.db-migrate";

interface Migration {
  tag: string;
  when: number;
  hash: string;
  statements: string[];
}

interface Journal {
  entries: { tag: string; when: number }[];
}

function readMigrations(): Migration[] {
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS, "meta", "_journal.json"), "utf8"),
  ) as Journal;
  return journal.entries.map(({ tag, when }) => {
    const sql = readFileSync(path.join(MIGRATIONS, `${tag}.sql`), "utf8");
    return {
      tag,
      when,
      hash: createHash("sha256").update(sql).digest("hex"),
      statements: sql
        .split("--> statement-breakpoint")
        .map((statement) => statement.trim())
        .filter(Boolean),
    };
  });
}

async function hasAppTables(client: pg.ClientBase): Promise<boolean> {
  const { rows } = await client.query<{ found: boolean }>(
    `select to_regclass('public."user"') is not null as found`,
  );
  return rows[0]?.found ?? false;
}

type Applied = Map<number, { hash: string; created_at: string }>;

/** Take the lock and read what is applied (in the open transaction). */
async function lockAndReadApplied(client: pg.ClientBase): Promise<Applied> {
  // Fail fast instead of queueing every query behind a long transaction.
  await client.query("set local lock_timeout = '10s'");
  await client.query("select pg_advisory_xact_lock(hashtext($1))", [LOCK]);
  await client.query(`create schema if not exists "drizzle"`);
  await client.query(
    `create table if not exists ${TABLE} (id serial primary key, hash text not null, created_at bigint)`,
  );
  const { rows } = await client.query<{ hash: string; created_at: string }>(
    `select hash, created_at from ${TABLE}`,
  );
  return new Map(rows.map((row) => [Number(row.created_at), row]));
}

async function record(client: pg.ClientBase, migration: Migration) {
  await client.query(
    `insert into ${TABLE} (hash, created_at) values ($1, $2)`,
    [migration.hash, migration.when],
  );
}

/**
 * A database `db:push` created has the tables of the first migration but no
 * history. Refuse it, or with `--baseline` record that migration as applied.
 */
async function adoptPushedDatabase(
  client: pg.ClientBase,
  applied: Applied,
  first: Migration | undefined,
  baseline: boolean,
) {
  if (applied.size > 0 || !(await hasAppTables(client))) {
    if (baseline) {
      console.info("[db] baseline: nothing to adopt");
    }
    return;
  }
  if (!(baseline && first)) {
    throw new Error(
      "This database has the app's tables but no migration history (it was created with `db:push`). Run `pnpm db:baseline` once to adopt it.",
    );
  }
  await record(client, first);
  applied.set(first.when, { hash: first.hash, created_at: String(first.when) });
  console.info(`[db] baseline: recorded ${first.tag} as applied`);
}

async function apply(client: pg.ClientBase, migration: Migration) {
  for (const statement of migration.statements) {
    try {
      await client.query(statement);
    } catch (error) {
      throw new Error(
        `Migration ${migration.tag} failed: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  }
  await record(client, migration);
}

async function migrateApp(
  connectionString: string,
  baseline: boolean,
): Promise<void> {
  const migrations = readMigrations();
  const client = new pg.Client({
    connectionString,
    application_name: "db-migrate",
  });
  await client.connect();
  try {
    await client.query("begin");
    const applied = await lockAndReadApplied(client);
    await adoptPushedDatabase(client, applied, migrations[0], baseline);
    const done: string[] = [];
    for (const migration of migrations) {
      const recorded = applied.get(migration.when);
      if (recorded && recorded.hash !== migration.hash) {
        throw new Error(
          `Migration ${migration.tag} was edited after it was applied. Revert the edit and add a new migration instead.`,
        );
      }
      if (!recorded) {
        await apply(client, migration);
        done.push(migration.tag);
      }
    }
    await client.query("commit");
    console.info(
      done.length === 0
        ? "[db] app schema is up to date"
        : `[db] applied ${done.length} migration(s): ${done.join(", ")}`,
    );
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
}

/** The Workflow SDK's own, idempotent and lock-protected bootstrap. */
function migrateWorkflow(connectionString: string): void {
  // The package's own `bootstrap` bin (also present in the image's migrate
  // target, see scripts/bundle-migrate.mjs).
  const setup = path.join(
    ROOT,
    "node_modules",
    "@workflow",
    "world-postgres",
    "bin",
    "setup.js",
  );
  const result = spawnSync(process.execPath, [setup], {
    stdio: "inherit",
    env: {
      ...process.env,
      WORKFLOW_POSTGRES_URL: connectionString,
      // It loads a `.env` file with dotenv, which prints a banner; the
      // environment is passed in already.
      DOTENV_CONFIG_QUIET: "true",
    },
  });
  if (result.status !== 0) {
    throw new Error(
      `The workflow tables bootstrap failed (exit ${result.status}).`,
    );
  }
}

async function main() {
  const args = new Set(process.argv.slice(2));
  // Local runs read .env.local like the app; real variables win over it.
  if (existsSync(path.join(ROOT, ".env.local"))) {
    process.loadEnvFile(path.join(ROOT, ".env.local"));
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set (see .env.example).");
  }
  // One migration job at a time, for both steps: the workflow bootstrap's
  // graphile-worker schema creation is not safe to run twice at once.
  const lock = new pg.Client({
    connectionString: databaseUrl,
    application_name: "db-migrate-lock",
  });
  await lock.connect();
  try {
    await lock.query("select pg_advisory_lock(hashtext($1))", [JOB_LOCK]);
    await migrateApp(databaseUrl, args.has("--baseline"));
    if (!args.has("--app-only")) {
      migrateWorkflow(process.env.WORKFLOW_POSTGRES_URL ?? databaseUrl);
    }
  } finally {
    // Ending the session releases the lock.
    await lock.end();
  }
}

main().catch((error: unknown) => {
  console.error("[db] migration failed:", error);
  process.exit(1);
});
