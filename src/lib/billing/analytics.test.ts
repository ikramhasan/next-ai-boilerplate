import { describe, expect, it } from "vitest";
import { personPlan, subscriptionEvents } from "./analytics";

const row = (
  plan: "plus" | "pro" | "max",
  status = "active",
  interval: "month" | "year" = "month",
) => ({ plan, status, interval });

const names = (...args: Parameters<typeof subscriptionEvents>) =>
  subscriptionEvents(...args).map(({ event }) => event);

describe("subscriptionEvents", () => {
  it("says nothing when nothing changed", () => {
    expect(names(row("pro"), row("pro"))).toEqual([]);
    expect(names(row("pro", "canceled"), row("pro", "canceled"))).toEqual([]);
    expect(names(undefined, row("pro", "incomplete"))).toEqual([]);
  });

  it("tells a subscription's life", () => {
    expect(names(undefined, row("pro"))).toEqual(["subscription_started"]);
    expect(names(row("pro", "incomplete"), row("pro"))).toEqual([
      "subscription_started",
    ]);
    expect(names(row("plus"), row("pro"))).toEqual(["subscription_upgraded"]);
    expect(names(row("pro"), row("pro", "active", "year"))).toEqual([
      "subscription_upgraded",
    ]);
    expect(names(row("pro"), row("plus"))).toEqual(["subscription_downgraded"]);
    expect(names(row("pro"), row("pro", "scheduled_cancel"))).toEqual([
      "subscription_cancel_scheduled",
    ]);
    expect(names(row("pro", "scheduled_cancel"), row("pro"))).toEqual([
      "subscription_resumed",
    ]);
    expect(names(row("pro"), row("pro", "past_due"))).toEqual([
      "subscription_payment_failed",
    ]);
    // Still failing: told once.
    expect(names(row("pro", "past_due"), row("pro", "unpaid"))).toEqual([]);
    expect(names(row("pro", "past_due"), row("pro", "canceled"))).toEqual([
      "subscription_ended",
    ]);
  });

  it("names the plan left behind", () => {
    expect(subscriptionEvents(row("plus"), row("max"))[0]?.properties).toEqual({
      product: "max",
      from: "plus",
      interval: "month",
    });
  });
});

it("shows what the person has now", () => {
  expect(personPlan(row("pro")).plan).toBe("pro");
  expect(personPlan(row("pro", "canceled")).plan).toBe("free");
});
