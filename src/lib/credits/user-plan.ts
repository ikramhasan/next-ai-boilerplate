import "server-only";
import { billingEnabled } from "@/lib/billing/config";
import { packRefusal } from "@/lib/billing/packs-store";
import { PLANS } from "@/lib/billing/plans";
import { findLiveSubscription } from "@/lib/billing/sync";
import { type CreditOffer, type CreditPlan, FREE_PLAN } from "./plan";

/**
 * The plan `userId` is on (the plan of their subscription,
 * `src/lib/billing/`, else Free) and what they are offered for more
 * credits. An admin is never limited, so never offered anything.
 */
export async function getUserPlan(
  userId: string,
  { isAdmin }: { isAdmin: boolean },
): Promise<{ plan: CreditPlan; offer: CreditOffer }> {
  if (!billingEnabled()) {
    return { plan: FREE_PLAN, offer: null };
  }
  const subscription = await findLiveSubscription(userId);
  if (!subscription) {
    return { plan: FREE_PLAN, offer: isAdmin ? null : "upgrade" };
  }
  const plan = PLANS[subscription.plan];
  return {
    plan: { id: plan.id, name: plan.name },
    offer:
      !isAdmin && packRefusal(subscription) === null ? "buy-credits" : null,
  };
}
