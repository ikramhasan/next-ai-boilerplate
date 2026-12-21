import "server-only";
import { isAPIError } from "better-auth/api";
import type { MessageKey } from "@/i18n/keys";
import { ActionError } from "@/lib/auth/action";
import { getAuth } from "@/lib/auth/auth";
import type { SessionUser } from "@/lib/auth/session";

/*
 * Proof asked for again, on a signed-in session, before a change a stolen
 * session cookie must not be able to make: the password, and the second
 * factor when it is on. Server actions only. Better Auth's step-up
 * endpoints answer the browser for sign-in alone: a code checked over HTTP
 * on a session with two-factor on is refused (`security-plugin.ts`), so
 * guessing codes costs whatever the calling action's rate limit allows.
 */

/** Answers a Better Auth refusal with `key`; anything else is rethrown. */
export async function refusedAs(
  key: MessageKey,
  check: () => Promise<unknown>,
): Promise<void> {
  try {
    await check();
  } catch (error) {
    if (isAPIError(error)) {
      throw new ActionError(400, key);
    }
    throw error;
  }
}

export async function provePassword(
  password: string | undefined,
  headers: Headers,
): Promise<void> {
  if (!password) {
    throw new ActionError(400, "settings.errors.enterPassword");
  }
  await refusedAs("settings.errors.wrongPassword", () =>
    getAuth().api.verifyPassword({ body: { password }, headers }),
  );
}

/**
 * With two-factor on, a code from the authenticator, or a backup code
 * (which this spends). Nothing to prove when it is off.
 */
export async function proveSecondFactor(
  user: Pick<SessionUser, "twoFactorEnabled">,
  input: string | undefined,
  headers: Headers,
): Promise<void> {
  if (!user.twoFactorEnabled) {
    return;
  }
  const code = input?.replace(/\s/g, "") ?? "";
  if (!code) {
    throw new ActionError(400, "settings.errors.enterTwoFactor");
  }
  await refusedAs("settings.errors.wrongTwoFactor", () =>
    /^\d{6}$/.test(code)
      ? getAuth().api.verifyTOTP({ body: { code }, headers })
      : getAuth().api.verifyBackupCode({
          body: { code, disableSession: true },
          headers,
        }),
  );
}
