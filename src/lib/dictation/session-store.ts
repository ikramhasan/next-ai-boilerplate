import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { modelCall } from "@/db/schema/chat";
import { readAppSettings } from "@/lib/admin/enforcement";
import { DEFAULT_CREDIT_MARKUP_BPS, DICTATION_MODEL_ID } from "@/lib/ai/limits";
import { reportGeneration } from "@/lib/analytics/ai";
import { dictationReserve, dictationSettlement } from "./charge";

/*
 * Dictation sessions as `model_call` rows of purpose `dictation` (see the
 * table's comment for the life cycle). No audio, transcript or anything
 * else the user said is ever stored: a row holds the session's timing and
 * its charge, nothing more.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const PURPOSE = "dictation";

const ownSession = (userId: string, id: string) =>
  and(
    eq(modelCall.id, id),
    eq(modelCall.userId, userId),
    eq(modelCall.purpose, PURPOSE),
  );

/**
 * Settle a `started` row as `status` at `endedAt`: its measured time
 * (rounded up to a second, at most the cap) at its frozen markup. Cost and
 * credits are written in the one statement, recomputed from the row.
 */
async function settle(
  tx: Transaction,
  row: { id: string; startedAt: Date; creditMarkupBps: number | null },
  status: "completed" | "interrupted",
  endedAt: Date,
) {
  const charge = dictationSettlement(
    row.startedAt,
    endedAt,
    row.creditMarkupBps ?? DEFAULT_CREDIT_MARKUP_BPS,
  );
  await tx
    .update(modelCall)
    .set({
      status,
      finishedAt: endedAt,
      latencyMs: charge.latencyMs,
      costNanoUsd: charge.costNanoUsd,
      creditMicros: charge.creditMicros,
      price: charge.price as unknown as Record<string, unknown>,
    })
    .where(and(eq(modelCall.id, row.id), eq(modelCall.status, "started")));
}

/**
 * Open a session for `userId`: in one transaction (under a per-user lock,
 * so parallel starts settle each other in turn), settle the user's earlier
 * sessions still `started` as `interrupted` up to now (a tab that died
 * never reported its end; a second tab replaces the first's session), then
 * insert the new row charged the full cap. Returns the row's id, which is
 * the session id the browser sees.
 */
export async function openDictationSession(
  userId: string,
  now = new Date(),
): Promise<string> {
  // The markup in force now is frozen on the row, as `startModelCall` does.
  const { creditMarkupBps } = await readAppSettings();
  const reserve = dictationReserve(creditMarkupBps);
  const opened = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`dictation:${userId}`}, 0))`,
    );
    const earlier = await tx
      .select({
        id: modelCall.id,
        startedAt: modelCall.startedAt,
        creditMarkupBps: modelCall.creditMarkupBps,
      })
      .from(modelCall)
      .where(
        and(
          eq(modelCall.userId, userId),
          eq(modelCall.purpose, PURPOSE),
          eq(modelCall.status, "started"),
        ),
      )
      .for("update");
    for (const row of earlier) {
      await settle(tx, row, "interrupted", now);
    }
    const id = await newId(tx);
    await tx.insert(modelCall).values({
      id,
      runId: null,
      userId,
      callKey: keyOf(id),
      stepId: PURPOSE,
      attempt: 1,
      purpose: PURPOSE,
      status: "started",
      requestedModelId: DICTATION_MODEL_ID,
      servedModelId: DICTATION_MODEL_ID,
      creditMarkupBps,
      costNanoUsd: reserve.costNanoUsd,
      creditMicros: reserve.creditMicros,
      price: reserve.price as unknown as Record<string, unknown>,
      startedAt: now,
    });
    return { id, settled: earlier.map((row) => row.id) };
  });
  for (const id of opened.settled) {
    reportGeneration(keyOf(id));
  }
  return opened.id;
}

const keyOf = (id: string) => `dictation:${id}`;

/** A time-ordered id from Postgres (`uuidv7()`, like `primaryId()`). */
async function newId(tx: Transaction): Promise<string> {
  const result = await tx.execute<{ id: string }>(sql`select uuidv7() as id`);
  const id = result.rows[0]?.id;
  if (!id) {
    throw new Error("uuidv7() returned no id.");
  }
  return id;
}

/**
 * Close the user's session `id`, charged for the time from its start until
 * now. False when the user has no such session (someone else's id and an
 * unknown one look the same). Idempotent: a session already settled is
 * left as it is, and the answer is still true.
 */
export async function endDictationSession(
  userId: string,
  id: string,
  now = new Date(),
): Promise<boolean> {
  const found = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: modelCall.id,
        status: modelCall.status,
        startedAt: modelCall.startedAt,
        creditMarkupBps: modelCall.creditMarkupBps,
      })
      .from(modelCall)
      .where(ownSession(userId, id))
      .for("update");
    if (!row) {
      return false;
    }
    if (row.status === "started") {
      await settle(tx, row, "completed", now);
    }
    return true;
  });
  if (found) {
    reportGeneration(keyOf(id));
  }
  return found;
}

/**
 * The provider refused to mint the session's key, so nothing was used:
 * delete the row (only while it is still `started`), like a model call the
 * provider refused before starting it.
 */
export async function abandonDictationSession(
  userId: string,
  id: string,
): Promise<void> {
  await db
    .delete(modelCall)
    .where(and(ownSession(userId, id), eq(modelCall.status, "started")));
}
