import { log } from "@/lib/log";
import "server-only";
import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { run, toolCharge } from "@/db/schema/chat";
import { connectionMeter, connectionToolkit } from "@/db/schema/connection";
import { readAppSettings } from "@/lib/admin/enforcement";
import { refreshRunTotals } from "@/lib/ai/chat/usage-store";
import { appCallOperation } from "@/lib/ai/tools/connection-prices";
import { toolChargeOf } from "@/lib/ai/tools/tool-prices";
import { type AppCall, type AppCallPage, getBackend } from "./backend";
import { connectionsSource } from "./config";
import {
  METER_BATCH,
  METER_CALL_MS,
  METER_GIVE_UP_MS,
  METER_GRACE_MS,
  METER_OVERLAP_MS,
  METER_PASS_FAILURES,
  METER_PASS_MS,
  METER_RETRY_MAX_MS,
  METER_SANDBOX_EVERY_MS,
  METER_SANDBOX_FOR_MS,
  METER_USAGE_RANGE_MS,
  METER_WAIT_MS,
} from "./limits";
import { getChatSessionId } from "./sessions";
import type { ToolkitAuthKind } from "./types";

/*
 * Charging for what connected apps cost (docs/architecture.md, "What
 * connections cost").
 *
 * Composio's own log of a session is the only source: it lists every app
 * call, those that code in the sandbox made included, which a tool's result
 * never shows. One `tool_charge` row per log entry, unique on its id, so
 * reading the log again, late or twice at once charges nothing twice.
 *
 * A session is read before its next app or sandbox call (so the credit
 * check there knows what came before), when its answer ends, and by the
 * scheduler until nothing more can appear.
 */

type Meter = typeof connectionMeter.$inferSelect;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** `tool_charge.tool_name` of what a session used: no single call's. */
const TOOL_NAME = "connections";

/**
 * Before an app or sandbox call of a run: charge what the chat's session
 * used so far, then note that this run is using it. Fails when it cannot be
 * noted: nothing may run unmetered. When Composio's log cannot be read the
 * call still goes ahead: what came before is charged late, not lost.
 */
export async function openMeter(
  owner: { userId: string; chatId: string; runId: string },
  { sandbox }: { sandbox: boolean },
): Promise<void> {
  const composioSessionId = await getChatSessionId(owner.userId, owner.chatId);
  const [existing] = await db
    .select()
    .from(connectionMeter)
    .where(eq(connectionMeter.composioSessionId, composioSessionId));
  if (existing) {
    await settleInTime([existing]);
  }
  const now = new Date();
  const activeUntil = new Date(now.getTime() + METER_CALL_MS);
  await db.transaction(async (tx) => {
    const { userId, runId } = await holdOwners(tx, owner);
    await tx
      .insert(connectionMeter)
      .values({
        composioSessionId,
        source: connectionsSource(),
        userId,
        runId,
        sandboxUsed: sandbox,
        activeUntil,
        meteredThrough: now,
      })
      .onConflictDoUpdate({
        target: connectionMeter.composioSessionId,
        set: {
          runId,
          sandboxUsed: sql`${connectionMeter.sandboxUsed} or excluded.sandbox_used`,
          activeUntil: sql`greatest(${connectionMeter.activeUntil}, excluded.active_until)`,
          retryAt: null,
          updatedAt: now,
        },
      });
  });
}

/**
 * Keep the account and the run from being deleted until the transaction
 * ends; null for one already gone. Call it before touching the meter's row:
 * a deletion takes the account, the run and then the meter, and taking them
 * in another order deadlocks with it.
 */
async function holdOwners(
  tx: Transaction,
  { userId, runId }: { userId: string | null; runId: string | null },
): Promise<{ userId: string | null; runId: string | null }> {
  const [owner] = userId
    ? await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .for("key share")
    : [];
  const [turn] = runId
    ? await tx
        .select({ id: run.id })
        .from(run)
        .where(eq(run.id, runId))
        .for("key share")
    : [];
  return { userId: owner?.id ?? null, runId: turn?.id ?? null };
}

/**
 * When a run's answer ends: charge what its connections used, so the
 * answer's figures include it. Never fails and never waits long: what is
 * missed here the scheduler charges.
 */
export async function settleRun(runId: string): Promise<void> {
  const meters = await db
    .select()
    .from(connectionMeter)
    .where(
      and(
        eq(connectionMeter.runId, runId),
        eq(connectionMeter.source, connectionsSource()),
      ),
    );
  if (meters.length > 0) {
    await settleInTime(meters);
  }
}

/** Settle, giving up waiting (not settling) after `METER_WAIT_MS`. */
async function settleInTime(meters: readonly Meter[]): Promise<void> {
  const deadline = Date.now() + METER_CALL_MS;
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, METER_WAIT_MS);
  });
  const settled = Promise.all(
    meters.map((meter) => settleQuietly(meter, deadline)),
  ).then(() => undefined);
  await Promise.race([settled, waited]);
  clearTimeout(timer);
}

/** Whether the session could be read. A failure is tried again later. */
async function settleQuietly(meter: Meter, deadline: number): Promise<boolean> {
  try {
    await settleMeter(meter, deadline);
    return true;
  } catch (error) {
    log.warn("[connections] could not read a session's usage yet", error);
    return false;
  }
}

/**
 * The scheduler's pass: sessions whose last call is over but whose log was
 * not read since, and sandboxes used in the last day, every hour (code can
 * keep running in one after its call returned). Returns how many were read.
 */
export async function settleDueMeters(now = new Date()): Promise<number> {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const due = await db
    .select()
    .from(connectionMeter)
    .where(
      and(
        eq(connectionMeter.source, connectionsSource()),
        gt(connectionMeter.activeUntil, ago(METER_GIVE_UP_MS)),
        or(isNull(connectionMeter.retryAt), lte(connectionMeter.retryAt, now)),
        or(
          and(
            lt(connectionMeter.activeUntil, ago(METER_GRACE_MS)),
            sql`${connectionMeter.meteredThrough} < ${connectionMeter.activeUntil} + make_interval(secs => ${METER_GRACE_MS / 1000})`,
          ),
          and(
            eq(connectionMeter.sandboxUsed, true),
            gt(connectionMeter.activeUntil, ago(METER_SANDBOX_FOR_MS)),
            lt(connectionMeter.meteredThrough, ago(METER_SANDBOX_EVERY_MS)),
          ),
        ),
      ),
    )
    .orderBy(asc(connectionMeter.updatedAt))
    .limit(METER_BATCH);
  // Well under the task's lease, so two passes never run side by side.
  const deadline = Date.now() + METER_PASS_MS;
  let read = 0;
  let failuresInARow = 0;
  for (const meter of due) {
    if (Date.now() >= deadline || failuresInARow >= METER_PASS_FAILURES) {
      break;
    }
    if (await settleQuietly(meter, deadline)) {
      read += 1;
      failuresInARow = 0;
      if (meter.runId) {
        await refreshRunTotals(meter.runId);
      }
    } else {
      failuresInARow += 1;
      await postpone(meter, now);
    }
  }
  return read;
}

/**
 * Try a session that could not be read again later: the longer ago it was
 * used, the longer the wait, up to an hour.
 */
async function postpone(meter: Meter, now: Date): Promise<void> {
  const age = now.getTime() - meter.activeUntil.getTime();
  const retryAt = new Date(now.getTime() + Math.min(age, METER_RETRY_MAX_MS));
  if (retryAt.getTime() >= meter.activeUntil.getTime() + METER_GIVE_UP_MS) {
    log.error(
      "[connections] gave up reading a session's usage: it was not charged",
    );
  }
  await db
    .update(connectionMeter)
    .set({ retryAt })
    .where(eq(connectionMeter.composioSessionId, meter.composioSessionId));
}

/**
 * Read what a session used since the last read, and charge it page by page:
 * a long log cut short by an error or the deadline keeps what was read.
 */
async function settleMeter(meter: Meter, deadline: number): Promise<void> {
  const backend = getBackend();
  const sessionId = meter.composioSessionId;
  const now = new Date();
  const from = new Date(meter.meteredThrough.getTime() - METER_OVERLAP_MS);
  let cursor: string | null = null;
  do {
    const page: AppCallPage = await backend.listAppCalls(sessionId, {
      from,
      to: now,
      ...(cursor === null ? {} : { cursor }),
    });
    await chargeUsage(sessionId, {
      calls: page.calls,
      readThrough: page.cursor === null ? now : page.readThrough,
    });
    cursor = page.cursor;
    if (cursor !== null && Date.now() >= deadline) {
      return;
    }
  } while (cursor !== null);

  if (meter.sandboxUsed) {
    // A session used for over a year outgrows the range: its oldest tokens
    // leave the total, and as many new ones go uncharged.
    const since = Math.max(
      meter.createdAt.getTime() - METER_OVERLAP_MS,
      now.getTime() - METER_USAGE_RANGE_MS,
    );
    const tokens = await backend.sandboxModelTokens(sessionId, new Date(since));
    await chargeUsage(sessionId, { calls: [], tokens, readThrough: null });
  }
}

/** Charge what one read found, and note how far it got, together. */
async function chargeUsage(
  sessionId: string,
  usage: {
    calls: readonly AppCall[];
    /** The session's token total so far, when it was read. */
    tokens?: number;
    readThrough: Date | null;
  },
): Promise<void> {
  const kinds = await authKindsOf(usage.calls);
  const { creditMarkupBps } = await readAppSettings();
  await db.transaction(async (tx) => {
    // One at a time per session: two reads charge the same tokens once. Not
    // the row's own lock, which must come after the owners' (`holdOwners`).
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`connection-meter:${sessionId}`}, 0))`,
    );
    const [meter] = await tx
      .select()
      .from(connectionMeter)
      .where(eq(connectionMeter.composioSessionId, sessionId));
    if (!meter) {
      return;
    }
    const charges = usage.calls.map((call) => ({
      key: call.logId,
      operation: appCallOperation(
        call.toolkit,
        kinds.get(call.toolkit) ?? null,
      ),
      units: 1,
    }));
    const tokens = Math.max(usage.tokens ?? 0, meter.sandboxTokensCharged);
    if (tokens > meter.sandboxTokensCharged) {
      charges.push({
        key: `tokens:${tokens}`,
        operation: "composio.sandbox-tokens",
        units: tokens - meter.sandboxTokensCharged,
      });
    }
    if (charges.length > 0) {
      const owners = await holdOwners(tx, meter);
      await tx
        .insert(toolCharge)
        .values(
          charges.map(({ key, operation, units }) => ({
            ...owners,
            chargeKey: `composio:${sessionId}:${key}`,
            toolName: TOOL_NAME,
            operation,
            units,
            creditMarkupBps,
            ...toolChargeOf(operation, units, creditMarkupBps),
          })),
        )
        .onConflictDoNothing({ target: toolCharge.chargeKey });
    }
    await tx
      .update(connectionMeter)
      .set({
        sandboxTokensCharged: tokens,
        ...(usage.readThrough
          ? {
              meteredThrough: sql`greatest(${connectionMeter.meteredThrough}, ${usage.readThrough.toISOString()}::timestamptz)`,
              retryAt: null,
            }
          : {}),
      })
      .where(eq(connectionMeter.composioSessionId, sessionId));
  });
}

/** How each app is connected, from our catalogue: its price depends on it. */
async function authKindsOf(
  calls: readonly AppCall[],
): Promise<Map<string, ToolkitAuthKind>> {
  const slugs = [...new Set(calls.map((call) => call.toolkit))];
  if (slugs.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      slug: connectionToolkit.slug,
      authKind: connectionToolkit.authKind,
    })
    .from(connectionToolkit)
    .where(
      and(
        eq(connectionToolkit.source, connectionsSource()),
        inArray(connectionToolkit.slug, slugs),
      ),
    );
  return new Map(rows.map((row) => [row.slug, row.authKind]));
}
