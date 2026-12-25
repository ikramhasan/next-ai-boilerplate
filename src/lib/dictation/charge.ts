import {
  DICTATION_MAX_SESSION_SECONDS,
  DICTATION_MODEL_ID,
  DICTATION_PRICE_NANO_USD_PER_HOUR,
} from "@/lib/ai/limits";
import { chargeMicros } from "@/lib/credits/math";

/*
 * What a dictation session costs. Pure (no server imports), for tests.
 *
 * Soniox bills the whole stream, by time, and reports no cost per session,
 * so a session is charged its list price for the time the server measured
 * between the session's start and its end (never a duration the browser
 * reports). Reserve-then-settle: a session is charged the full cap when it
 * starts, and settled down to its measured time when it ends.
 */

const SECONDS_PER_HOUR = 3600n;

/** Milliseconds from start to end, between 0 and the session cap. */
export function dictationElapsedMs(startedAt: Date, endedAt: Date): number {
  const elapsed = endedAt.getTime() - startedAt.getTime();
  return Math.min(Math.max(elapsed, 0), DICTATION_MAX_SESSION_SECONDS * 1000);
}

/** Billed seconds: the elapsed time rounded up to a whole second, capped. */
export function dictationBilledSeconds(elapsedMs: number): number {
  const seconds = Math.ceil(Math.max(elapsedMs, 0) / 1000);
  return Math.min(seconds, DICTATION_MAX_SESSION_SECONDS);
}

/** Price of `seconds` of audio at `nanoUsdPerHour`, rounded up. */
export function audioCostNanoUsd(
  seconds: number,
  nanoUsdPerHour: number,
): number {
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new RangeError("Billed seconds must be a non-negative integer.");
  }
  const numerator = BigInt(seconds) * BigInt(nanoUsdPerHour);
  return Number((numerator + SECONDS_PER_HOUR - 1n) / SECONDS_PER_HOUR);
}

/** List price of `seconds` of stream, in nano-USD, rounded up. */
export const dictationCostNanoUsd = (seconds: number): number =>
  audioCostNanoUsd(seconds, DICTATION_PRICE_NANO_USD_PER_HOUR);

/** How a dictation row's cost was computed (`model_call.price`). */
export interface DictationAppliedPrice {
  kind: "dictation";
  modelId: string;
  /** Soniox's list price: billed by stream time. */
  nanoUsdPerHour: number;
  billedSeconds: number;
  /** `reserve`: the full cap, charged at start; `measured`: settled. */
  basis: "reserve" | "measured";
}

/** The cost and credit columns of a dictation row for `seconds`. */
function dictationCharge(
  seconds: number,
  markupBps: number,
  basis: DictationAppliedPrice["basis"],
) {
  const costNanoUsd = dictationCostNanoUsd(seconds);
  const price: DictationAppliedPrice = {
    kind: "dictation",
    modelId: DICTATION_MODEL_ID,
    nanoUsdPerHour: DICTATION_PRICE_NANO_USD_PER_HOUR,
    billedSeconds: seconds,
    basis,
  };
  return {
    costNanoUsd,
    creditMicros: chargeMicros(costNanoUsd, markupBps),
    price,
  };
}

/** The charge a session reserves when it starts: the full cap. */
export function dictationReserve(markupBps: number) {
  return dictationCharge(DICTATION_MAX_SESSION_SECONDS, markupBps, "reserve");
}

/** The settled charge of a session that ran from `startedAt` to `endedAt`. */
export function dictationSettlement(
  startedAt: Date,
  endedAt: Date,
  markupBps: number,
) {
  const elapsedMs = dictationElapsedMs(startedAt, endedAt);
  return {
    latencyMs: elapsedMs,
    ...dictationCharge(
      dictationBilledSeconds(elapsedMs),
      markupBps,
      "measured",
    ),
  };
}
