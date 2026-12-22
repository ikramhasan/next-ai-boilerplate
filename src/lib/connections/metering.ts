import { log } from "@/lib/log";
import "server-only";
import { and, asc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { toolCharge } from "@/db/schema/chat";
import { connectionMeter, connectionToolkit } from "@/db/schema/connection";
import { readAppSettings } from "@/lib/admin/enforcement";
import { refreshRunTotals } from "@/lib/ai/chat/usage-store";
import { appCallOperation } from "@/lib/ai/tools/connection-prices";
import { type ToolOperation, toolChargeOf } from "@/lib/ai/tools/tool-prices";
import { type AppCall, getBackend } from "./backend";
import { connectionsSource } from "./config";
import {
  METER_BATCH,
  METER_CALL_MS,
  METER_GIVE_UP_MS,
  METER_GRACE_MS,
  METER_OVERLAP_MS,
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

/** Rows per insert: Postgres takes at most 65,535 parameters. */
const INSERT_CHUNK = 1000;

/** `tool_charge.tool_name` of what a session used: no single call's. */
const TOOL_NAME = "connections";

/**
 * Before an app or sandbox call of a run: charge what the chat's session
 * used so far, then note that this run is using it. Fails when it cannot be
 * noted: nothing may run unmetered.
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
  await db
    .insert(connectionMeter)
    .values({
      composioSessionId,
      source: connectionsSource(),
      userId: owner.userId,
      runId: owner.runId,
      sandboxUsed: sandbox,
      activeUntil,
      meteredThrough: now,
    })
    .onConflictDoUpdate({
      target: connectionMeter.composioSessionId,
      set: {
        runId: owner.runId,
        sandboxUsed: sql`${connectionMeter.sandboxUsed} or excluded.sandbox_used`,
        activeUntil: sql`greatest(${connectionMeter.activeUntil}, excluded.active_until)`,
        updatedAt: now,
      },
    });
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
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, METER_WAIT_MS);
  });
  const settled = Promise.all(meters.map(settleQuietly)).then(() => undefined);
  await Promise.race([settled, waited]);
  clearTimeout(timer);
}

/** Whether the session was read. A failure is logged and tried again later. */
async function settleQuietly(meter: Meter): Promise<boolean> {
  try {
    await settleMeter(meter);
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
    // One that keeps failing goes to the back, so it never blocks others.
    .orderBy(asc(connectionMeter.updatedAt))
    .limit(METER_BATCH);
  let read = 0;
  for (const meter of due) {
    if (await settleQuietly(meter)) {
      read += 1;
      if (meter.runId) {
        await refreshRunTotals(meter.runId);
      }
    } else {
      await db
        .update(connectionMeter)
        .set({ updatedAt: now })
        .where(eq(connectionMeter.composioSessionId, meter.composioSessionId));
    }
  }
  return read;
}

/** Read what a session used since the last read, and charge it. */
async function settleMeter(meter: Meter): Promise<void> {
  const backend = getBackend();
  const sessionId = meter.composioSessionId;
  const now = new Date();
  const calls = await backend.listAppCalls(sessionId, {
    from: new Date(meter.meteredThrough.getTime() - METER_OVERLAP_MS),
    to: now,
  });
  const tokens = meter.sandboxUsed
    ? await backend.sandboxModelTokens(
        sessionId,
        new Date(
          Math.max(
            meter.createdAt.getTime() - METER_OVERLAP_MS,
            now.getTime() - METER_USAGE_RANGE_MS,
          ),
        ),
      )
    : 0;
  const kinds = await authKindsOf(calls);
  const { creditMarkupBps } = await readAppSettings();

  await db.transaction(async (tx) => {
    // Locked: two reads at once charge the same tokens once.
    const [current] = await tx
      .select()
      .from(connectionMeter)
      .where(eq(connectionMeter.composioSessionId, sessionId))
      .for("update");
    if (!current) {
      return;
    }
    const charges = calls.map((call) => ({
      key: call.logId,
      operation: appCallOperation(
        call.toolkit,
        kinds.get(call.toolkit) ?? null,
      ),
      units: 1,
    }));
    const newTokens = tokens - current.sandboxTokensCharged;
    if (newTokens > 0) {
      charges.push({
        key: `tokens:${tokens}`,
        operation: "composio.sandbox-tokens",
        units: newTokens,
      });
    }
    await insertCharges(tx, current, charges, creditMarkupBps);
    await tx
      .update(connectionMeter)
      .set({
        meteredThrough: sql`greatest(${connectionMeter.meteredThrough}, ${now.toISOString()}::timestamptz)`,
        sandboxTokensCharged: Math.max(tokens, current.sandboxTokensCharged),
      })
      .where(eq(connectionMeter.composioSessionId, sessionId));
  });
}

async function insertCharges(
  tx: Transaction,
  meter: Meter,
  charges: readonly { key: string; operation: ToolOperation; units: number }[],
  creditMarkupBps: number,
): Promise<void> {
  const rows = charges.map(({ key, operation, units }) => ({
    runId: meter.runId,
    userId: meter.userId,
    chargeKey: `composio:${meter.composioSessionId}:${key}`,
    toolName: TOOL_NAME,
    operation,
    units,
    creditMarkupBps,
    ...toolChargeOf(operation, units, creditMarkupBps),
  }));
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    await tx
      .insert(toolCharge)
      .values(rows.slice(start, start + INSERT_CHUNK))
      .onConflictDoNothing({ target: toolCharge.chargeKey });
  }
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
