import "server-only";
import { billingEnabled } from "@/lib/billing/config";
import { PLANS } from "@/lib/billing/plans";
import { findLiveSubscription } from "@/lib/billing/sync";
import { type CreditPlan, FREE_PLAN } from "./plan";

/**
 * The plan `userId` is on: the plan of their subscription
 * (`src/lib/billing/`), else Free.
 */
export async function getUserPlan(userId: string): Promise<CreditPlan> {
  if (!billingEnabled()) {
    return FREE_PLAN;
  }
  const subscription = await findLiveSubscription(userId);
  if (!subscription) {
    return FREE_PLAN;
  }
  const plan = PLANS[subscription.plan];
  return { id: plan.id, name: plan.name };
}
