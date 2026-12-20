import type { Locale } from "@/i18n/config";
import { formatCredits } from "./format";

/*
 * What the sidebar's credit meter says, from a balance. Pure and
 * client-safe; every figure is in credits (never dollars or tokens). The
 * words come from the `shell.creditMeter` messages through the translator
 * the component passes in.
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

type CreditMeterMessage =
  | `status.${CreditMeterLevel}`
  | `summary.${CreditMeterLevel}`
  | "figures.used"
  | "figures.usedShort"
  | "figures.left"
  | "figures.leftShort"
  | "figures.unlimited"
  | "figures.empty";

/**
 * The `shell.creditMeter` messages: `useTranslations("shell.creditMeter")`
 * in a component, `createTranslator(...)` in a test.
 */
export type CreditMeterTranslator = (
  key: CreditMeterMessage,
  values?: Record<string, string>,
) => string;

/**
 * Longer figures lines drop the word "credits" to stay on one line. A
 * link beside them ("Upgrade", "Buy credits") shares the line: the two
 * together get `LINE_MAX_CHARS`.
 */
const FIGURES_MAX_CHARS = 28;
const LINE_MAX_CHARS = 32;

function figuresLine(
  t: CreditMeterTranslator,
  amount: string,
  granted: string,
  verb: "used" | "left",
  maxChars: number,
): string {
  const full = t(`figures.${verb}`, { amount, granted });
  return full.length <= maxChars
    ? full
    : t(`figures.${verb}Short`, { amount, granted });
}

/**
 * Whether the balance needs attention: `low` or `exhausted` (or a plan
 * that granted nothing). Where a subscriber is offered a credit pack.
 */
export function isCreditMeterShort(balance: CreditMeterBalance): boolean {
  if (balance.remainingMicros <= 0) {
    return true;
  }
  return (
    balance.grantedMicros > 0 &&
    balance.usedMicros / balance.grantedMicros >= LOW_CREDITS_AT
  );
}

export function readCreditMeter(
  balance: CreditMeterBalance,
  {
    unlimited,
    locale,
    t,
    linkChars = 0,
  }: {
    unlimited?: boolean;
    locale: Locale;
    t: CreditMeterTranslator;
    /** The length of a link's label sharing the figures line; 0: none. */
    linkChars?: number;
  },
): CreditMeterReading {
  const maxChars = Math.min(FIGURES_MAX_CHARS, LINE_MAX_CHARS - linkChars);
  const used = formatCredits(Math.max(balance.usedMicros, 0), locale);
  const granted = formatCredits(Math.max(balance.grantedMicros, 0), locale);
  const left = formatCredits(Math.max(balance.remainingMicros, 0), locale);
  const values = { used, granted, left };

  if (unlimited) {
    return {
      level: "unlimited",
      ratio: 0,
      status: t("status.unlimited"),
      figures: t("figures.unlimited", values),
      summary: t("summary.unlimited", values),
    };
  }
  if (balance.grantedMicros <= 0 && balance.remainingMicros <= 0) {
    return {
      level: "empty",
      ratio: 0,
      status: t("status.empty"),
      figures: t("figures.empty"),
      summary: t("summary.empty"),
    };
  }
  if (balance.remainingMicros <= 0) {
    return {
      level: "exhausted",
      ratio: 1,
      status: t("status.exhausted"),
      figures: figuresLine(t, used, granted, "used", maxChars),
      summary: t("summary.exhausted", values),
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
      status: t("status.low"),
      // The figure that matters now is what is left.
      figures: figuresLine(t, left, granted, "left", maxChars),
      summary: t("summary.low", values),
    };
  }
  return {
    level: "normal",
    ratio,
    status: t("status.normal", values),
    figures: figuresLine(t, used, granted, "used", maxChars),
    summary: t("summary.normal", values),
  };
}
