import {
  daysBetween,
  type UsageRange,
  usageRangeWindow,
} from "@/components/usage/usage-range";
import { utcDayStart } from "@/lib/ai/limits";
import type { SpendPeriod } from "./filters";

/*
 * Time windows of the admin figures. Pure. Everything is whole UTC days,
 * like the usage page and the daily spend cap: "7 days" is today and the
 * six days before it, and its previous period is the seven days before
 * that.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface Window {
  from: Date;
  to: Date;
}

/** The last `days` whole UTC days, today included. */
export function lastDays(days: number, now = new Date()): Window {
  const to = new Date(utcDayStart(now).getTime() + DAY_MS);
  return { from: new Date(to.getTime() - days * DAY_MS), to };
}

/** The window of the same length just before `window`. */
export function previousWindow(window: Window): Window {
  const length = window.to.getTime() - window.from.getTime();
  return { from: new Date(window.from.getTime() - length), to: window.from };
}

/** Start of a spend period (null: all time). */
export function periodStart(
  period: SpendPeriod,
  now = new Date(),
): Date | null {
  switch (period) {
    case "today":
      return utcDayStart(now);
    case "7d":
      return lastDays(7, now).from;
    case "30d":
      return lastDays(30, now).from;
    default:
      return null;
  }
}

/** A usage range's window and its days (for zero-filled series). */
export function rangeDays(range: UsageRange, now = new Date()) {
  const window = usageRangeWindow(range, now);
  return { ...window, days: daysBetween(window.from, window.to) };
}

/** A figure now and in the previous period. */
export interface Delta {
  current: number;
  previous: number;
}
