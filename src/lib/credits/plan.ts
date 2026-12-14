/*
 * The plan a user is on, as the credit meter shows it. There is one plan
 * today, so this is a constant; a real lookup (a subscription row, a
 * billing provider) replaces `getUserPlan` and keeps its signature.
 * Client-safe: only the plan's display data, no prices.
 */

export interface CreditPlan {
  /** Stable id, for a future plan table or billing provider. */
  id: string;
  /** Display name: "Free". The meter adds the word "plan". */
  name: string;
}

export const FREE_PLAN: CreditPlan = { id: "free", name: "Free" };

/** The plan `userId` is on. Async, so a real lookup can replace it. */
export async function getUserPlan(_userId: string): Promise<CreditPlan> {
  return FREE_PLAN;
}
