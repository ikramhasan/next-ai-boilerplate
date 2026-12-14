import { formatCredits } from "./format";

/*
 * What the sidebar's credit meter says, from a balance. Pure and
 * client-safe; every figure is in credits (never dollars or tokens).
 */

/** From this share of the grant used, the meter warns. */
const LOW_CREDITS_AT = 0.8;

export type CreditMeterLevel =
  /** Plenty left. */
  | "normal"
  /** `LOW_CREDITS_AT` or more of the grant used. */
  | "low"
  /** Nothing left (or overdrawn): new answers are refused. */
  | "exhausted"
  /** The plan granted nothing. */
  | "empty"
  /** Metered, never limited (admins). */
  | "unlimited";

export interface CreditMeterBalance {
  grantedMicros: number;
  usedMicros: number;
  /** Negative after an overdraft. */
  remainingMicros: number;
}

export interface CreditMeterReading {
  level: CreditMeterLevel;
  /** Share of the grant used, clamped to 0..1 (0 when unlimited). */
  ratio: number;
  /** The status on the plan row: "180 left", "Running low", ... */
  status: string;
  /** The figures line: "320 of 500 credits used". */
  figures: string;
  /** One sentence with everything, for the tooltip and screen readers. */
  summary: string;
}

/** Longer figures lines drop the word "credits" to stay on one line. */
const FIGURES_MAX_CHARS = 28;

function figuresLine(
  amount: string,
  granted: string,
  verb: "used" | "left",
): string {
  const full = `${amount} of ${granted} credits ${verb}`;
  return full.length <= FIGURES_MAX_CHARS
    ? full
    : `${amount} of ${granted} ${verb}`;
}

export function readCreditMeter(
  balance: CreditMeterBalance,
  options: { unlimited?: boolean } = {},
): CreditMeterReading {
  const used = formatCredits(Math.max(balance.usedMicros, 0));
  const granted = formatCredits(Math.max(balance.grantedMicros, 0));
  const left = formatCredits(Math.max(balance.remainingMicros, 0));

  if (options.unlimited) {
    return {
      level: "unlimited",
      ratio: 0,
      status: "Not limited",
      figures: `${used} credits used`,
      summary: `${used} credits used. Your usage is metered, not limited.`,
    };
  }
  if (balance.grantedMicros <= 0 && balance.remainingMicros <= 0) {
    return {
      level: "empty",
      ratio: 0,
      status: "No credits",
      figures: "Your plan has no credits",
      summary: "Your plan has no credits, so new answers can't be written.",
    };
  }
  if (balance.remainingMicros <= 0) {
    return {
      level: "exhausted",
      ratio: 1,
      status: "Out of credits",
      figures: figuresLine(used, granted, "used"),
      summary: `Out of credits: ${used} of ${granted} used, so new answers can't be written.`,
    };
  }
  const ratio = Math.min(
    Math.max(balance.usedMicros / balance.grantedMicros, 0),
    1,
  );
  if (ratio >= LOW_CREDITS_AT) {
    return {
      level: "low",
      ratio,
      status: "Running low",
      // The figure that matters now is what is left.
      figures: figuresLine(left, granted, "left"),
      summary: `Running low: ${left} of ${granted} credits left.`,
    };
  }
  return {
    level: "normal",
    ratio,
    status: `${left} left`,
    figures: figuresLine(used, granted, "used"),
    summary: `${used} of ${granted} credits used, ${left} left.`,
  };
}
