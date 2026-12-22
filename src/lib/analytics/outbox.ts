import "server-only";
import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import type { db as database } from "@/db/client";
import { db } from "@/db/client";
import { analyticsOutbox } from "@/db/schema/analytics";
import { log } from "@/lib/log";
import { type AnalyticsConfig, analyticsApi, analyticsConfig } from "./config";
import type { BillingEvents } from "./events";

/*
 * Delivery that survives a crash, for what must not be lost: billing
 * events (stored in the transaction that made the change) and the deletion
 * of a person (stored by a trigger on `user`). The scheduler sends what is
 * due every minute; a row goes once the provider accepted it. A repeat
 * carries the same id and time, which the provider counts once.
 */

type Transaction = Parameters<Parameters<typeof database.transaction>[0]>[0];
type OutboxRow = typeof analyticsOutbox.$inferSelect;

const BATCH_SIZE = 200;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_BACKOFF_MINUTES = 360;
/** Older than this, a row is given up (the provider was off for a month). */
const MAX_AGE_DAYS = 30;

/** Store a billing event with the change it describes. */
export async function queueBillingEvent<Name extends keyof BillingEvents>(
  tx: Transaction,
  userId: string,
  event: Name,
  properties: BillingEvents[Name],
  /** Facts to set on the person with it. */
  person?: Record<string, string>,
): Promise<void> {
  if (!analyticsConfig()) {
    return;
  }
  await tx.insert(analyticsOutbox).values({
    kind: "event",
    distinctId: userId,
    event,
    properties: { ...properties, ...(person ? { $set: person } : {}) },
  });
}

async function post(url: string, body: unknown, key?: string): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`The analytics provider answered ${response.status}.`);
  }
}

function sendEvents(config: AnalyticsConfig, rows: OutboxRow[]) {
  return post(`${config.host.replace(/\/$/, "")}/batch/`, {
    api_key: config.key,
    batch: rows.map((row) => ({
      event: row.event,
      uuid: row.id,
      distinct_id: row.distinctId,
      timestamp: row.occurredAt.toISOString(),
      properties: { ...row.properties, $geoip_disable: true, $is_server: true },
    })),
  });
}

function deletePersons(rows: OutboxRow[]) {
  const api = analyticsApi();
  if (!api) {
    throw new Error(
      "POSTHOG_PERSONAL_API_KEY and POSTHOG_PROJECT_ID are needed to delete a person.",
    );
  }
  return post(
    `${api.host.replace(/\/$/, "")}/api/projects/${api.projectId}/persons/bulk_delete/`,
    {
      distinct_ids: rows.map((row) => row.distinctId),
      delete_events: true,
      delete_recordings: true,
    },
    api.key,
  );
}

const idsOf = (rows: OutboxRow[]) => rows.map((row) => row.id);

async function attempt(
  rows: OutboxRow[],
  send: (rows: OutboxRow[]) => Promise<void>,
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }
  try {
    await send(rows);
  } catch (error) {
    await db
      .update(analyticsOutbox)
      .set({
        attempts: sql`${analyticsOutbox.attempts} + 1`,
        nextAttemptAt: sql`now() + make_interval(mins => least(power(2, least(${analyticsOutbox.attempts}, 10))::int, ${MAX_BACKOFF_MINUTES}))`,
      })
      .where(inArray(analyticsOutbox.id, idsOf(rows)));
    log.warn(`[analytics] ${rows.length} item(s) not delivered`, error);
    return 0;
  }
  await db
    .delete(analyticsOutbox)
    .where(inArray(analyticsOutbox.id, idsOf(rows)));
  return rows.length;
}

function due(kind: OutboxRow["kind"]) {
  return db
    .select()
    .from(analyticsOutbox)
    .where(
      and(
        eq(analyticsOutbox.kind, kind),
        lte(analyticsOutbox.nextAttemptAt, sql`now()`),
      ),
    )
    .orderBy(asc(analyticsOutbox.nextAttemptAt))
    .limit(BATCH_SIZE);
}

/** The scheduler's pass. Returns how many rows were delivered. */
export async function deliverOutbox(): Promise<number> {
  const given = await db
    .delete(analyticsOutbox)
    .where(
      lt(
        analyticsOutbox.occurredAt,
        sql`now() - make_interval(days => ${MAX_AGE_DAYS})`,
      ),
    )
    .returning({ kind: analyticsOutbox.kind });
  const config = analyticsConfig();
  if (!config) {
    // Off: deletions wait (it may be on again tomorrow), then age out.
    return 0;
  }
  if (given.length > 0) {
    log.error(`[analytics] gave up on ${given.length} undelivered item(s)`);
  }
  const events = await attempt(await due("event"), (rows) =>
    sendEvents(config, rows),
  );
  const deletions = await attempt(await due("delete-person"), deletePersons);
  return events + deletions;
}
