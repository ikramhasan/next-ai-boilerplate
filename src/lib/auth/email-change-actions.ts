"use server";

import { z } from "zod";
import { type MessageKey, messageKey } from "@/i18n/keys";
import { getRequestLocale, translateKey } from "@/i18n/server";
import { ActionError, type ActionResult, runAction } from "@/lib/auth/action";
import { userHasPassword } from "@/lib/auth/data";
import {
  cancelOwnEmailChange,
  checkEmailChangeAllowed,
  EmailChangeRefusal,
  type EmailChangeRefusalCode,
  resendEmailChangeCode,
  startEmailChange,
  verifyEmailChangeCode,
} from "@/lib/auth/email-change";
import { normalizeCode } from "@/lib/auth/email-change-code";
import type { EmailChangeProgress } from "@/lib/auth/email-change-types";
import {
  authRequestHeaders,
  type CurrentSession,
  getCurrentSession,
  type SessionUser,
} from "@/lib/auth/session";
import { provePassword, proveSecondFactor } from "@/lib/auth/step-up";
import { isSessionFresh } from "@/lib/auth/sudo";

/*
 * Server actions of the email change (`email-change.ts` has the rules).
 * The user and session always come from the request's session; the client
 * sends only the new address, its own proofs and the codes.
 */

const REFUSAL_KEYS: Record<EmailChangeRefusalCode, MessageKey> = {
  "same-email": "settings.emailChange.errors.sameEmail",
  disposable: "auth.errors.disposableEmail",
  cooldown: "settings.emailChange.errors.cooldown",
  expired: "settings.emailChange.errors.expired",
  "wrong-code": "settings.emailChange.errors.wrongCode",
  "too-many-attempts": "settings.emailChange.errors.tooManyAttempts",
  "too-many-sends": "errors.tooManyAttempts",
  "daily-limit": "settings.emailChange.errors.dailyLimit",
  unavailable: "settings.emailChange.errors.unavailable",
};

/** These end the request: the dialog starts over. */
const RESTARTS = new Set<EmailChangeRefusalCode>([
  "expired",
  "too-many-attempts",
  "unavailable",
]);

/**
 * A step's outcome for the dialog. Refusals that end the request become a
 * `restart` with its reason; the others are errors on the step itself.
 */
async function progress(
  run: () => Promise<EmailChangeProgress>,
): Promise<EmailChangeProgress> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof EmailChangeRefusal)) {
      throw error;
    }
    const key = REFUSAL_KEYS[error.code];
    if (RESTARTS.has(error.code)) {
      const locale = await getRequestLocale();
      return { kind: "restart", error: translateKey(locale, key) ?? key };
    }
    const limited =
      error.code === "too-many-sends" || error.code === "daily-limit";
    throw new ActionError(limited ? 429 : 400, key);
  }
}

/** This request's session, the one the change belongs to. */
async function currentSessionOf(user: SessionUser): Promise<CurrentSession> {
  const current = await getCurrentSession();
  if (!(current && current.user.id === user.id)) {
    throw new ActionError(403, "errors.sessionEnded");
  }
  return current;
}

/**
 * The first proof: the password, or for an account without one a sign-in
 * in the last 10 minutes (a cookie cannot renew that, `sudo.ts`).
 */
async function proveIdentity(
  user: SessionUser,
  current: CurrentSession,
  password: string | undefined,
  headers: Headers,
) {
  if (!(await userHasPassword(user.id))) {
    if (!isSessionFresh(current.session)) {
      throw new ActionError(403, "settings.emailChange.errors.signInAgain");
    }
    return;
  }
  await provePassword(password, headers);
}

const startSchema = z.object({
  newEmail: z
    .string(messageKey("auth.errors.invalidEmail"))
    .trim()
    .max(254, messageKey("auth.errors.invalidEmail"))
    .pipe(z.email(messageKey("auth.errors.invalidEmail")))
    .transform((email) => email.toLowerCase()),
  password: z.string().max(256).optional(),
  twoFactorCode: z.string().max(64).optional(),
});

/** Step one: the new address and the proofs. Sends the first code. */
export async function startEmailChangeAction(
  input: unknown,
): Promise<ActionResult<EmailChangeProgress>> {
  return runAction(
    startSchema,
    input,
    async ({ newEmail, password, twoFactorCode }, user) => {
      const headers = await authRequestHeaders();
      const current = await currentSessionOf(user);
      return progress(async () => {
        // Refusals that need no proof first: no backup code is spent on a
        // request that cannot go ahead.
        await checkEmailChangeAllowed(user.id, newEmail);
        // Proof that the person asking is the account's owner, not someone
        // holding its session cookie.
        await proveIdentity(user, current, password, headers);
        await proveSecondFactor(user, twoFactorCode, headers);
        return {
          kind: "code",
          step: await startEmailChange(
            { userId: user.id, sessionId: current.session.id },
            newEmail,
            headers,
          ),
        };
      });
    },
    // Every try checks the password: this is its brute-force limit too.
    { rateLimit: { name: "email-change-start", window: 60 * 60, max: 5 } },
  );
}

const codeSchema = z.object({
  code: z
    .string(messageKey("settings.emailChange.errors.enterCode"))
    .max(16, messageKey("settings.emailChange.errors.enterCode"))
    .transform((code) => normalizeCode(code))
    .refine((code) => code !== null, {
      message: messageKey("settings.emailChange.errors.enterCode"),
    }),
});

/** A code from the current address, then from the new one. */
export async function verifyEmailChangeCodeAction(
  input: unknown,
): Promise<ActionResult<EmailChangeProgress>> {
  return runAction(
    codeSchema,
    input,
    async ({ code }, user) => {
      const headers = await authRequestHeaders();
      const current = await currentSessionOf(user);
      return progress(() =>
        verifyEmailChangeCode(
          { userId: user.id, sessionId: current.session.id },
          code ?? "",
          headers,
        ),
      );
    },
    { rateLimit: { name: "email-change-verify", window: 60 * 60, max: 30 } },
  );
}

/** A new code for the step in progress. */
export async function resendEmailChangeCodeAction(
  input: unknown,
): Promise<ActionResult<EmailChangeProgress>> {
  return runAction(
    z.object({}).strict(),
    input ?? {},
    async (_data, user) => {
      const headers = await authRequestHeaders();
      const current = await currentSessionOf(user);
      return progress(async () => ({
        kind: "code",
        step: await resendEmailChangeCode(
          { userId: user.id, sessionId: current.session.id },
          headers,
        ),
      }));
    },
    { rateLimit: { name: "email-change-resend", window: 60 * 60, max: 10 } },
  );
}

/** The dialog was closed: the request in progress ends. */
export async function cancelEmailChangeAction(
  input: unknown,
): Promise<ActionResult> {
  return runAction(z.object({}).strict(), input ?? {}, async (_data, user) => {
    const current = await currentSessionOf(user);
    await cancelOwnEmailChange({
      userId: user.id,
      sessionId: current.session.id,
    });
    return null;
  });
}
