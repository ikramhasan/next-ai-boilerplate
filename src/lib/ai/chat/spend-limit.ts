import "server-only";
import { GLOBAL_DAILY_SPEND_CAP_NANO_USD } from "@/lib/ai/limits";
import { spendCapReached } from "./chat-store";

/*
 * The daily spend caps as a refusal, shared by everything that starts new
 * spend: a chat turn (`startChatTurn`) and a dictation session
 * (`startDictationSession`). Sentences for users: no dollars.
 */

const NANO_USD_PER_USD = 1_000_000_000;
let globalCapLoggedAt = 0;

/** One line a minute per process while the global breaker is open. */
function logGlobalCapTrip(spentNanoUsd: number) {
  const now = Date.now();
  if (now - globalCapLoggedAt < 60_000) {
    return;
  }
  globalCapLoggedAt = now;
  const spent = (spentNanoUsd / NANO_USD_PER_USD).toFixed(2);
  const cap = (GLOBAL_DAILY_SPEND_CAP_NANO_USD / NANO_USD_PER_USD).toFixed(2);
  console.warn(
    `[chat] global daily spend cap reached: ${spent} of ${cap} USD since 00:00 UTC, refusing new turns and dictation (GLOBAL_DAILY_SPEND_CAP_NANO_USD in src/lib/ai/limits.ts)`,
  );
}

/**
 * The sentence to refuse new spend with when the user's or everyone's
 * daily cap is reached, else null.
 */
export async function spendLimitRefusal(
  userId: string,
): Promise<string | null> {
  const capped = await spendCapReached(userId);
  if (capped?.scope === "user") {
    return "You have reached today's usage limit.";
  }
  if (capped?.scope === "global") {
    logGlobalCapTrip(capped.spentNanoUsd);
    return "The service has reached today's usage limit. Try again after 00:00 UTC.";
  }
  return null;
}
