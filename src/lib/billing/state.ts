import { MICRO_CREDITS_PER_CREDIT } from "@/lib/ai/limits";
import {
  type BillingInterval,
  PLANS,
  type PlanChoice,
  type PlanId,
} from "./plans";
import {
  type BillingSubscriptionView,
  LIVE_STATUSES,
  PAID_STATUSES,
} from "./types";

/*
 * The rules of billing as pure functions: what a provider snapshot means,
 * which month of credits is in force, and the arithmetic of granting,
 * topping up and expiring them. No clock, no database, no network: every
 * function takes the time it reasons about, so the rules are tested
 * exhaustively (`state.test.ts`) and `allowance.ts` only applies them.
 */

/** A subscription as the provider reports it, parsed (`creem-schemas.ts`). */
export interface SubscriptionSnapshot {
  id: string;
  status: string;
  productId: string;
  /** The product's `external_id`: what maps it to a plan. */
  externalId: string | null;
  customerId: string;
  /** `metadata.userId`, set by our checkout; null for a foreign one. */
  userId: string | null;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  canceledAt: Date | null;
  /** The most recent paid or refunded payment. */
  lastTransaction: {
    id: string;
    /** `paid`, `refunded`, ... */
    status: string;
    /** The period that payment was for. */
    periodStart: Date | null;
    /** Null when the provider did not say. */
    amountPaidCents?: number | null;
  } | null;
}

/** The period in force is paid for: the plan's credits are granted. */
export function isPaidStatus(status: string): boolean {
  return PAID_STATUSES.includes(status);
}

/** The subscription exists for the user (their plan; no second one). */
export function isLiveStatus(status: string): boolean {
  return LIVE_STATUSES.includes(status);
}

const SAME_INSTANT_MS = 1000;

export function sameInstant(a: Date | null, b: Date | null): boolean {
  return (
    a !== null &&
    b !== null &&
    Math.abs(a.getTime() - b.getTime()) < SAME_INSTANT_MS
  );
}

/**
 * Whether the payment for the period in force was refunded in full. Read
 * from the subscription itself, not from a `refund.created` event: the
 * provider also emits that event for the unused time of a period it
 * restarted (monthly → yearly), whose payment is for an earlier period
 * and so never matches here.
 */
export function isPeriodRefunded(snapshot: SubscriptionSnapshot): boolean {
  return (
    snapshot.lastTransaction?.status === "refunded" &&
    sameInstant(
      snapshot.lastTransaction.periodStart,
      snapshot.currentPeriodStart,
    )
  );
}

/** A plan's monthly credits, in micro-credits. */
export function planRateMicros(plan: PlanId): number {
  return PLANS[plan].creditsPerMonth * MICRO_CREDITS_PER_CREDIT;
}

/**
 * `date` plus `months` calendar months, in UTC, the day clamped to the
 * target month's length (31 January + 1 month = 28 or 29 February).
 * Always computed from the same anchor, so the clamp never accumulates.
 */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0),
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}

export interface AllowanceMonth {
  start: Date;
  end: Date;
}

/** Months of credits in a yearly period. */
const MONTHS_PER_YEAR = 12;

/**
 * The month of credits `now` falls in, for a paid period
 * `[cycleStart, cycleEnd)`: the whole period for a monthly subscription,
 * one of twelve calendar-month slices for a yearly one (the last runs to
 * the period's end, whatever the calendar says, so there is never a
 * thirteenth). Null outside the period.
 */
export function allowanceMonthAt(
  cycleStart: Date,
  cycleEnd: Date,
  interval: BillingInterval,
  now: Date,
): AllowanceMonth | null {
  if (now < cycleStart || now >= cycleEnd) {
    return null;
  }
  if (interval === "month") {
    return { start: cycleStart, end: cycleEnd };
  }
  for (let index = 0; index < MONTHS_PER_YEAR; index += 1) {
    const start = addMonths(cycleStart, index);
    const naturalEnd = addMonths(cycleStart, index + 1);
    const last = index === MONTHS_PER_YEAR - 1;
    const end = last || naturalEnd > cycleEnd ? cycleEnd : naturalEnd;
    if (now >= start && now < end) {
      return { start, end };
    }
    if (end >= cycleEnd) {
      break;
    }
  }
  return null;
}

/** Share of `[start, end)` still ahead of `now`, 0..1. */
function remainingShare(start: Date, end: Date, now: Date): number {
  const length = end.getTime() - start.getTime();
  if (length <= 0) {
    return 0;
  }
  const left = end.getTime() - now.getTime();
  return Math.min(Math.max(left / length, 0), 1);
}

/**
 * Whole credits only: a grant never ends in fractions of a credit. To the
 * nearest one, as the provider rounds its prorated charge to the nearest
 * cent: an upgrade seconds after subscribing adds the whole difference.
 */
function wholeCredits(micros: number): number {
  return (
    Math.round(micros / MICRO_CREDITS_PER_CREDIT) * MICRO_CREDITS_PER_CREDIT
  );
}

/**
 * Credits added to a month already granted when the plan goes up in it:
 * the difference between the plans for the part of the month still ahead,
 * like the prorated charge the provider makes. Nothing for a lower plan.
 */
export function topUpMicros(args: {
  rateMicros: number;
  newRateMicros: number;
  month: AllowanceMonth;
  now: Date;
}): number {
  const difference = args.newRateMicros - args.rateMicros;
  if (difference <= 0) {
    return 0;
  }
  return wholeCredits(
    difference * remainingShare(args.month.start, args.month.end, args.now),
  );
}

/**
 * What is left of a month's credits: granted, minus a debt the user
 * brought into the month (paid first), minus everything used since the
 * first grant. Usage draws on the month's credits before any others, so
 * credits that do not expire (sign-up, an admin's) are spent last.
 * Clamped to 0..granted: usage beyond the month's credits came from the
 * others, and a settled-down charge (dictation's reserve) cannot return
 * more than was granted.
 */
export function unusedMicros(args: {
  grantedMicros: number;
  baseMicros: number;
  usedBeforeMicros: number;
  usedNowMicros: number;
}): number {
  const debt = Math.min(args.baseMicros, 0);
  const used = args.usedNowMicros - args.usedBeforeMicros;
  const left = args.grantedMicros + debt - used;
  return Math.min(Math.max(left, 0), args.grantedMicros);
}

/**
 * What a month's expiry takes back: what is left of its credits, but
 * never more than the user holds. Credits taken back during the month by
 * something other than usage (a credit pack's refund, an admin's negative
 * adjustment) are invisible to `unusedMicros`; without this cap the
 * expiry would take them a second time and leave a debt.
 */
export function expiryMicros(unused: number, balanceMicros: number): number {
  return Math.min(unused, Math.max(balanceMicros, 0));
}

/**
 * Credits used ahead of time in a month that a new period cut short at
 * `now`: what was used beyond the share of the month that had passed.
 * The provider refunds the unused time of such a month, so this much was
 * used but not paid for; it comes off the new period's first grant. Zero
 * for a month that ran its course.
 */
export function carryMicros(args: {
  grantedMicros: number;
  unusedMicros: number;
  month: AllowanceMonth;
  now: Date;
}): number {
  const used = args.grantedMicros - args.unusedMicros;
  const elapsed =
    1 - remainingShare(args.month.start, args.month.end, args.now);
  const earned = Math.floor(args.grantedMicros * elapsed);
  return Math.max(used - earned, 0);
}

/**
 * A month's first grant: the plan's credits less what was carried in, in
 * whole credits.
 */
export function firstGrantMicros(rateMicros: number, carried: number): number {
  return wholeCredits(Math.max(rateMicros - Math.max(carried, 0), 0));
}

/** How the billing page describes a live subscription. */
export function viewState(status: string): BillingSubscriptionView["state"] {
  if (status === "scheduled_cancel") {
    return "ending";
  }
  if (status === "past_due" || status === "unpaid") {
    return "payment-failed";
  }
  if (status === "paused") {
    return "paused";
  }
  return "active";
}

/**
 * When a change waiting for the period's end may be sent to the provider:
 * inside the last `leadMs` of the period, but not in its final
 * `safetyMs` (the renewal is charged at the period's end; a change landing
 * after it would restart the period and charge a second time).
 */
export function pendingChangeDue(args: {
  periodEnd: Date;
  now: Date;
  leadMs: number;
  safetyMs: number;
}): boolean {
  const left = args.periodEnd.getTime() - args.now.getTime();
  return left <= args.leadMs && left > args.safetyMs;
}

/** The choice a stored row is on. */
export function choiceOf(row: PlanChoice): PlanChoice {
  return { plan: row.plan, interval: row.interval };
}
