import { log } from "@/lib/log";

/** Waits before each retry of a failed write. */
const RETRY_DELAYS_MS = [100, 400] as const;

/**
 * `write`, retried after each of `delays` when it throws (used for a model
 * call's completion write: a lost one leaves the call charged its input
 * side only). The first attempt runs at once, so a success costs no delay.
 * Throws the last error once every attempt failed.
 */
export async function withRetries<T>(
  write: () => Promise<T>,
  delays: readonly number[] = RETRY_DELAYS_MS,
): Promise<T> {
  for (const delay of delays) {
    try {
      return await write();
    } catch (error) {
      log.warn(`[chat] a write failed; retrying in ${delay} ms`, error);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return write();
}
