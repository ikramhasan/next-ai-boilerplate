import type { BetterAuthPlugin } from "better-auth";
import { isAPIError } from "better-auth/api";

/*
 * Better Auth's `haveIBeenPwned` asks api.pwnedpasswords.com about every
 * new password (sign-up, change, reset) and turns any failed answer into a
 * 500: one dropped request or a 502 and the person's sign-up fails with
 * "something went wrong". This plugin, listed after it, retries that
 * check a few times. It still fails closed: a password the service could
 * not check is refused, never accepted unchecked.
 */

/** Waits before each retry; the check runs once more after each. */
const PASSWORD_CHECK_RETRY_DELAYS_MS = [250, 1000];

/** The service could not be asked (its answer, not the password). */
function checkFailed(error: unknown): boolean {
  return (
    isAPIError(error) &&
    error.statusCode === 500 &&
    error.message.startsWith("Failed to check password")
  );
}

type Hash = (password: string) => Promise<string>;

/** `hash` with the breach check retried when the service failed. */
export function retryingHash(
  hash: Hash,
  delays: readonly number[] = PASSWORD_CHECK_RETRY_DELAYS_MS,
): Hash {
  return async (password) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await hash(password);
      } catch (error) {
        const delay = delays[attempt];
        if (!checkFailed(error) || delay === undefined) {
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  };
}

export function passwordCheckRetry() {
  return {
    id: "password-check-retry",
    init(ctx) {
      return {
        context: {
          password: { ...ctx.password, hash: retryingHash(ctx.password.hash) },
        },
      };
    },
  } satisfies BetterAuthPlugin;
}
