import { log } from "@/lib/log";
import "server-only";
import { db } from "@/db/client";
import { toolCharge } from "@/db/schema/chat";
import { readAppSettings } from "@/lib/admin/enforcement";
import { waitForActiveRun } from "@/lib/ai/chat/usage-store";
import { withRetries } from "@/lib/ai/chat/write-retry";
import type { ToolContext } from "./run-tool";
import { isPaid, type ToolOperation, toolChargeOf } from "./tool-prices";

/*
 * Charging for what tools pay providers (`tool-prices.ts`): call
 * `assertCanPay` before a request and `recordToolCharge` once the provider
 * answered, from inside the tool's step.
 */

/**
 * Refuse a paid request for a user with no credits left (an admin's run is
 * exempt: `run.credit_exempt`), with the same `out-of-credits` error a
 * model call gets. Free operations pass without a lookup.
 */
export async function assertCanPay(
  context: ToolContext,
  operation: ToolOperation,
): Promise<void> {
  if (!isPaid(operation)) {
    return;
  }
  await waitForActiveRun(
    context.runId,
    { userId: context.userId },
    { needsCredits: true },
  );
}

/**
 * Record `units` of an operation the provider answered, at today's price
 * and markup (both frozen on the row). Once per operation and step
 * execution (`charge_key`): a repeat of the same execution records
 * nothing; a re-run of the step made its requests again and is charged
 * again.
 *
 * Free operations are recorded too: the admin's figures count them.
 *
 * A failed write is logged, never thrown: the provider has answered, and
 * failing the step would run the request (and its bill) again. Like a model
 * call whose completion write failed, the request then goes uncharged.
 */
export async function recordToolCharge(
  context: ToolContext,
  operation: ToolOperation,
  units = 1,
): Promise<void> {
  try {
    await withRetries(async () => {
      const { creditMarkupBps } = await readAppSettings();
      const amount = toolChargeOf(operation, units, creditMarkupBps);
      await db
        .insert(toolCharge)
        .values({
          runId: context.runId,
          userId: context.userId,
          chargeKey: `${context.runId}:${context.toolCallId}:${context.attempt}:${operation}`,
          toolName: context.toolName,
          operation,
          units,
          pricePerThousandNanoUsd: amount.pricePerThousandNanoUsd,
          costNanoUsd: amount.costNanoUsd,
          creditMarkupBps,
          creditMicros: amount.creditMicros,
        })
        .onConflictDoNothing({ target: toolCharge.chargeKey });
    });
  } catch (error) {
    log.error(`[tools] could not record a charge for ${operation}`, error);
  }
}
