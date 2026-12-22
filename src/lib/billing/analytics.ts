import type { BillingSubscriptionRow } from "@/db/schema/billing";
import type { BillingEvents } from "@/lib/analytics/events";
import { isUpgrade, sameChoice } from "./plans";
import { isLiveStatus, isPaidStatus } from "./state";

/*
 * What a change of the stored subscription means as analytics events: the
 * row before and after a snapshot was written (`sync.ts`), never a
 * webhook's type. Pure. A snapshot that changes nothing means nothing, so
 * however often a subscription is synced each event is told once.
 */

type Facts = Pick<BillingSubscriptionRow, "plan" | "interval" | "status">;

type SubscriptionEvent = {
  [Name in Extract<keyof BillingEvents, `subscription_${string}`>]: {
    event: Name;
    properties: BillingEvents[Name];
  };
}[Extract<keyof BillingEvents, `subscription_${string}`>];

function statusEvent(before: string, after: string) {
  if (after === before) {
    return null;
  }
  if (after === "scheduled_cancel") {
    return "subscription_cancel_scheduled" as const;
  }
  if (before === "scheduled_cancel" && after === "active") {
    return "subscription_resumed" as const;
  }
  if (isPaidStatus(before) && isLiveStatus(after) && !isPaidStatus(after)) {
    return "subscription_payment_failed" as const;
  }
  return null;
}

export function subscriptionEvents(
  before: Facts | undefined,
  after: Facts,
): SubscriptionEvent[] {
  const at = { product: after.plan, interval: after.interval };
  const wasLive = before !== undefined && isLiveStatus(before.status);
  if (!isLiveStatus(after.status)) {
    return wasLive ? [{ event: "subscription_ended", properties: at }] : [];
  }
  if (!wasLive) {
    return [{ event: "subscription_started", properties: at }];
  }
  const events: SubscriptionEvent[] = [];
  if (!sameChoice(before, after)) {
    events.push({
      event: isUpgrade(before, after)
        ? "subscription_upgraded"
        : "subscription_downgraded",
      properties: { ...at, from: before.plan },
    });
  }
  const status = statusEvent(before.status, after.status);
  if (status) {
    events.push({ event: status, properties: at });
  }
  return events;
}

/** The plan shown on the person: what they have now. */
export function personPlan(after: Facts): Record<string, string> {
  return isLiveStatus(after.status)
    ? { plan: after.plan, plan_interval: after.interval }
    : { plan: "free", plan_interval: "none" };
}
