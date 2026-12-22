import { sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db/client";
import { log } from "@/lib/log";

const TIMEOUT_MS = 2000;

/**
 * Readiness probe: can this instance serve traffic? Checks the database, so
 * point deploy health gates and orchestrators here, and keep the cheap,
 * dependency-free `/api/health` for liveness (restarting the app does not fix
 * a database outage). Errors stay in the server log, never in the response.
 */
export async function GET() {
  await connection();
  const database = await checkDatabase();
  const ready = database === "ok";
  return Response.json(
    { status: ready ? "ok" : "unavailable", checks: { database } },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

async function checkDatabase(): Promise<"ok" | "error"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)),
      TIMEOUT_MS,
    );
  });
  try {
    await Promise.race([db.execute(sql`select 1`), timeout]);
    return "ok";
  } catch (error) {
    log.error("[health] database check failed", error);
    return "error";
  } finally {
    clearTimeout(timer);
  }
}
