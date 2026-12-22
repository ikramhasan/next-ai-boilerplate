import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/env";
import { aboutNobody, log } from "@/lib/log";

/*
 * The app's one Postgres pool and Drizzle instance.
 *
 * No schema object is passed to Drizzle, on purpose. Tables live in one file
 * per feature under `src/db/schema/` (drizzle-kit finds them by glob), and
 * code imports the tables it queries straight from their file:
 *
 *   import { db } from "@/db/client";
 *   import { modelPrice } from "@/db/schema/model-price";
 *   await db.select().from(modelPrice);
 *
 * The SQL-like query builder (select/insert/update/delete, joins,
 * transactions) needs no schema object, so there is no shared index file that
 * every feature has to edit (and fight over) and no barrel file. The only API
 * this gives up is the relational `db.query.<table>` API. A feature that wants
 * it can wrap the same pool with just its own tables:
 *
 *   drizzle({ client: db.$client, schema: { ...myTables }, casing: "snake_case" })
 *
 * Libraries that take a schema (the Better Auth Drizzle adapter) get their own
 * tables passed directly.
 */

type Database = NodePgDatabase & { $client: Pool };

function createDatabase(): Database {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    // One long-lived Node server: a modest pool per process. Postgres defaults
    // to 100 connections, shared with the Workflow SDK's own pool.
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5000,
    application_name: "next-ai-boilerplate",
  });
  // An idle client can lose its connection (database restart, network blip).
  // Without a listener that error would crash the process; the pool already
  // discards the broken client, so log and carry on.
  pool.on("error", (error) => {
    log.error("[db] idle client error", error, aboutNobody());
  });
  return drizzle({ client: pool, casing: "snake_case" });
}

// Dev hot reloads re-evaluate this module. Keeping the instance on
// `globalThis` stops each reload from opening a new pool and leaking
// connections. In production the module is evaluated once anyway.
const globalForDb = globalThis as typeof globalThis & {
  __appDatabase?: Database;
};

export const db: Database = globalForDb.__appDatabase ?? createDatabase();
globalForDb.__appDatabase = db;

/**
 * Close every pooled connection. Call once on shutdown (after in-flight
 * requests finish); `db` is unusable afterwards.
 */
export async function closeDb(): Promise<void> {
  globalForDb.__appDatabase = undefined;
  await db.$client.end();
}
