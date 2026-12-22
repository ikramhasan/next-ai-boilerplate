import "server-only";
import { openMeter } from "@/lib/connections/metering";
import { connectionStepError } from "./connection-calls";
import type { ToolContext } from "./run-tool";
import { assertCanPay } from "./tool-charge-store";

/**
 * Right before a step calls Composio to run app actions or sandbox code
 * (`beforeCall` in `multi-execute-effect.ts`): charge what this chat's
 * connections used until now, then refuse a user with no credits left. In
 * that order, so a turn cannot run batch after batch on a stale balance.
 */
export async function beforeAppCalls(
  context: ToolContext,
  { sandbox }: { sandbox: boolean },
): Promise<void> {
  try {
    await openMeter(context, { sandbox });
  } catch (error) {
    throw connectionStepError(error, { retryUpstream: true });
  }
  await assertCanPay(context, "composio.app");
}
