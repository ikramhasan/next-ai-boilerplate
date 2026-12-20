/*
 * The plan a user is on, as the credit meter shows it. Client-safe: only
 * the plan's display data, no prices. The lookup is `user-plan.ts`.
 */

export interface CreditPlan {
  /** `free`, or a paid plan's id (`src/lib/billing/plans.ts`). */
  id: string;
  /** Display name: "Free", "Pro". The meter adds the word "plan". */
  name: string;
}

export const FREE_PLAN: CreditPlan = { id: "free", name: "Free" };

/**
 * What a user is offered for more credits, where paid plans are sold:
 * `upgrade` (the plans) on the Free plan, `buy-credits` (a credit pack) on
 * a paid plan whose payment is in order, null otherwise (no billing, an
 * admin, a plan whose payment failed).
 */
export type CreditOffer = "upgrade" | "buy-credits" | null;
