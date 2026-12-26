import { log } from "@/lib/log";
import "server-only";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { billingSubscription } from "@/db/schema/billing";
import { appOrigin } from "@/lib/auth/route";
import { getBackend } from "./backend";
import type { CancelAnswer } from "./cancel-answer";
import { saveCancelAnswer } from "./cancellations";
import { billingEnabled, billingMocked, billingSource } from "./config";
import { BillingRefusal, BillingUpstreamError } from "./errors";
import { CREEM_LINK_HOSTS } from "./limits";
import { isUpgrade, type PlanChoice, sameChoice } from "./plans";
import { productIdFor } from "./products";
import { choiceOf, isLiveStatus, viewState } from "./state";
import { findLiveSubscription, syncSubscription } from "./sync";
import type { BillingSubscriptionView } from "./types";

/*
 * What a user does with their plan: buy it, change it, end it, take the
 * ending back. Every function takes the session's user id and finds the
 * subscription from it; no id of a subscription, customer or product ever
 * comes from the client. After anything that changes the subscription at
 * the provider, the row is written again from a fresh snapshot
 * (`syncSubscription`): the provider's answer, not our intention, is what
 * gets stored.
 */

/**
 * A link the provider gave us, checked before a browser is sent there:
 * `https` on one of Creem's hosts. The mock's are paths inside the app.
 */
export function providerLink(url: string | null): string {
  if (url && billingMocked() && url.startsWith("/") && !url.startsWith("//")) {
    return url;
  }
  const parsed = url && URL.canParse(url) ? new URL(url) : null;
  const trusted =
    parsed?.protocol === "https:" && CREEM_LINK_HOSTS.includes(parsed.hostname);
  if (!(parsed && trusted)) {
    throw new BillingUpstreamError(
      "Creem sent a link to an unexpected place.",
      { retryable: false },
    );
  }
  return parsed.toString();
}

/** What the billing page shows of the user's subscription; null: none. */
export async function getSubscriptionView(
  userId: string,
): Promise<BillingSubscriptionView | null> {
  const row = await findLiveSubscription(userId);
  if (!row) {
    return null;
  }
  return {
    plan: row.plan,
    interval: row.interval,
    state: viewState(row.status),
    periodEnd: row.currentPeriodEnd.toISOString(),
    pending:
      row.pendingPlan && row.pendingInterval
        ? { plan: row.pendingPlan, interval: row.pendingInterval }
        : null,
  };
}

/**
 * A hosted checkout for the plan. Refused for someone who has a plan
 * (they change it instead); the database would refuse the second
 * subscription anyway, but only after it was paid for.
 */
export async function startCheckout(
  user: { id: string; email: string },
  choice: PlanChoice,
): Promise<string> {
  if (await findLiveSubscription(user.id)) {
    throw new BillingRefusal("alreadySubscribed");
  }
  const checkout = await getBackend().createCheckout({
    productId: await productIdFor(choice),
    userId: user.id,
    customerEmail: user.email,
    // Creem adds `checkout_id` and friends; the page confirms with it.
    successUrl: `${appOrigin()}/settings/billing`,
  });
  return providerLink(checkout.url);
}

/**
 * The customer is back from the checkout: fetch it (never trust the URL
 * they came back with), and if it was this user's and was paid, write the
 * subscription now instead of waiting for the webhook.
 */
export async function confirmCheckout(
  userId: string,
  checkoutId: string,
): Promise<"active" | "pending"> {
  const checkout = await getBackend().getCheckout(checkoutId);
  if (checkout?.userId !== userId || !checkout.subscriptionId) {
    return "pending";
  }
  const result = await syncSubscription(checkout.subscriptionId);
  return result.outcome === "synced" ? "active" : "pending";
}

async function setPending(rowId: string, choice: PlanChoice | null) {
  await db
    .update(billingSubscription)
    .set({
      pendingPlan: choice?.plan ?? null,
      pendingInterval: choice?.interval ?? null,
    })
    .where(eq(billingSubscription.id, rowId));
}

/**
 * Move to another plan. An upgrade happens now and the provider charges
 * the prorated difference; anything else is noted on the row and sent
 * just before the renewal (`reconcile.ts`).
 */
export async function changePlan(
  userId: string,
  choice: PlanChoice,
): Promise<"changed" | "scheduled" | "unchanged"> {
  const row = await findLiveSubscription(userId);
  if (!row) {
    throw new BillingRefusal("noSubscription");
  }
  if (sameChoice(choiceOf(row), choice)) {
    await setPending(row.id, null);
    return "unchanged";
  }
  if (row.status === "scheduled_cancel") {
    throw new BillingRefusal("ending");
  }
  if (row.status !== "active") {
    throw new BillingRefusal("paymentFailed");
  }
  // Fails here, before anything is promised, if the store lacks the plan.
  const productId = await productIdFor(choice);
  if (!isUpgrade(choiceOf(row), choice)) {
    await setPending(row.id, choice);
    return "scheduled";
  }
  try {
    await getBackend().changeProduct(row.subscriptionId, productId, "charge");
  } finally {
    // Whether it went through, was declined or timed out: store what the
    // provider says now.
    await syncSubscription(row.subscriptionId).catch((error: unknown) => {
      log.error("[billing] sync after a plan change failed", error);
    });
  }
  await setPending(row.id, null);
  return "changed";
}

/** Drop a change that was waiting for the period's end. */
export async function keepCurrentPlan(userId: string): Promise<void> {
  const row = await findLiveSubscription(userId);
  if (!row) {
    throw new BillingRefusal("noSubscription");
  }
  await setPending(row.id, null);
}

/** Whether the subscription, as last fetched, ends or has ended. */
async function isEnding(rowId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: billingSubscription.status })
    .from(billingSubscription)
    .where(eq(billingSubscription.id, rowId));
  return row?.status === "scheduled_cancel" || row?.status === "canceled";
}

/**
 * End the plan. A paid one runs until its period ends (and can be resumed
 * until then); one whose payment failed has nothing left to run and ends
 * now. Why, if they said, is kept once the provider has taken it; that
 * can fail without the cancellation failing.
 */
export async function cancelPlan(
  userId: string,
  answer: CancelAnswer,
): Promise<void> {
  const row = await findLiveSubscription(userId);
  if (!row) {
    throw new BillingRefusal("noSubscription");
  }
  if (row.status === "scheduled_cancel") {
    // Sent again (the first try seemed to fail, or another tab).
    await saveCancelAnswer(row, answer);
    return;
  }
  const paid = row.status === "active" || row.status === "trialing";
  let failure: { error: unknown } | null = null;
  try {
    await getBackend().cancel(row.subscriptionId, paid ? "period-end" : "now");
  } catch (error) {
    failure = { error };
  }
  await syncSubscription(row.subscriptionId).catch((error: unknown) => {
    log.error("[billing] sync after a cancellation failed", error);
  });
  // A call that timed out may have been taken: what the provider says now
  // decides, not the call.
  if (failure && !(await isEnding(row.id))) {
    throw failure.error;
  }
  await setPending(row.id, null);
  await saveCancelAnswer(row, answer);
}

/** Take back a cancellation that has not taken effect yet. */
export async function resumePlan(userId: string): Promise<void> {
  const row = await findLiveSubscription(userId);
  if (!row) {
    throw new BillingRefusal("noSubscription");
  }
  if (row.status !== "scheduled_cancel") {
    throw new BillingRefusal("notEnding");
  }
  try {
    await getBackend().resume(row.subscriptionId);
  } finally {
    await syncSubscription(row.subscriptionId).catch((error: unknown) => {
      log.error("[billing] sync after a resume failed", error);
    });
  }
}

/**
 * A link to the provider's portal for the user's own customer record:
 * their card and invoices. The customer id comes from their latest
 * subscription row, live or not (someone whose plan ended can still fetch
 * an invoice).
 *
 * Refused when another account's subscription is on the same customer: the
 * provider matches customers by email, which can change hands, and the portal
 * would open the other person's card, invoices and plan.
 */
export async function portalUrl(userId: string): Promise<string> {
  const [row] = await db
    .select({ customerId: billingSubscription.customerId })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.userId, userId),
      ),
    )
    .orderBy(desc(billingSubscription.createdAt))
    .limit(1);
  if (!row) {
    throw new BillingRefusal("noSubscription");
  }
  const [other] = await db
    .select({ id: billingSubscription.id })
    .from(billingSubscription)
    .where(
      and(
        eq(billingSubscription.source, billingSource()),
        eq(billingSubscription.customerId, row.customerId),
        ne(billingSubscription.userId, userId),
      ),
    )
    .limit(1);
  if (other) {
    log.error(
      `[billing] customer ${row.customerId} belongs to more than one account: the portal stays closed to both, manage it at the provider`,
    );
    throw new BillingRefusal("noSubscription");
  }
  return providerLink(await getBackend().portalLink(row.customerId));
}

/**
 * End the user's subscription at the provider at once, because their
 * account is being deleted: nobody may keep being charged for an account
 * that no longer exists. Throws when the provider could not be reached or
 * refused, and the caller then does not delete the account.
 */
export async function endSubscriptionForDeletedAccount(
  userId: string,
): Promise<void> {
  if (!billingEnabled()) {
    return;
  }
  const row = await findLiveSubscription(userId);
  if (!row) {
    return;
  }
  try {
    await getBackend().cancel(row.subscriptionId, "now");
  } catch (error) {
    // Ended already (and we had not heard) is what we wanted.
    const snapshot =
      error instanceof BillingUpstreamError && error.status === 400
        ? await getBackend().getSubscription(row.subscriptionId)
        : null;
    if (!snapshot || isLiveStatus(snapshot.status)) {
      throw error;
    }
  }
}
