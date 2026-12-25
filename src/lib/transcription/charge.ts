import {
  TRANSCRIPTION_MODEL_ID,
  TRANSCRIPTION_PRICE_NANO_USD_PER_HOUR,
  TRANSCRIPTION_PROVIDER_MAX_SECONDS,
} from "@/lib/ai/limits";
import { chargeMicros } from "@/lib/credits/math";
import { audioCostNanoUsd } from "@/lib/dictation/charge";

/*
 * What transcribing a recording costs. Pure, for tests. Reserve-then-settle,
 * like dictation: the length the server read from the file is charged before
 * it is sent (the provider's longest when the file does not say), and the
 * length the provider reports replaces it. Never a length from the client.
 */

/** Whole seconds, rounded up, between 1 and the provider's longest. */
export function transcriptionSeconds(ms: number | null): number {
  if (ms === null) {
    return TRANSCRIPTION_PROVIDER_MAX_SECONDS;
  }
  return Math.min(
    Math.max(Math.ceil(ms / 1000), 1),
    TRANSCRIPTION_PROVIDER_MAX_SECONDS,
  );
}

/** The cost and credit columns of a transcription's row for `seconds`. */
export function transcriptionCharge(
  seconds: number,
  markupBps: number,
  /** `reserve`: before it is sent; `reported`: the provider's length. */
  basis: "reserve" | "reported",
) {
  const costNanoUsd = audioCostNanoUsd(
    seconds,
    TRANSCRIPTION_PRICE_NANO_USD_PER_HOUR,
  );
  return {
    costNanoUsd,
    creditMicros: chargeMicros(costNanoUsd, markupBps),
    /** How it was computed (`model_call.price`). */
    price: {
      kind: "transcription",
      modelId: TRANSCRIPTION_MODEL_ID,
      nanoUsdPerHour: TRANSCRIPTION_PRICE_NANO_USD_PER_HOUR,
      billedSeconds: seconds,
      basis,
    } as Record<string, unknown>,
  };
}
