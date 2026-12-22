import { useTranslations } from "next-intl";
import { PASSWORD_RULES } from "@/lib/auth/config";

/*
 * User-facing copy for Better Auth error codes. Messages never say whether
 * an account exists, and never echo server internals. Safe in the browser.
 * The text lives in `auth.errors` (`src/i18n/messages/<locale>/auth.json`);
 * Better Auth's own `message` is never shown.
 */

/** A translator for `auth.errors`: `useTranslations("auth.errors")`. */
export type AuthErrorTranslator = ReturnType<
  typeof useTranslations<"auth.errors">
>;

type AuthErrorKey = Parameters<AuthErrorTranslator>[0];

const MESSAGE_KEYS: Record<string, AuthErrorKey> = {
  INVALID_EMAIL_OR_PASSWORD: "invalidEmailOrPassword",
  INVALID_EMAIL: "invalidEmail",
  PASSWORD_TOO_SHORT: "passwordTooShort",
  PASSWORD_TOO_LONG: "passwordTooLong",
  PASSWORD_COMPROMISED: "passwordCompromised",
  INVALID_PASSWORD: "invalidPassword",
  INVALID_TOKEN: "invalidToken",
  TOKEN_EXPIRED: "tokenExpired",
  INVALID_CODE: "invalidCode",
  INVALID_BACKUP_CODE: "invalidBackupCode",
  TOTP_ALGORITHM_MISMATCH: "totpAlgorithmMismatch",
  ACCOUNT_TEMPORARILY_LOCKED: "accountLocked",
  TOO_MANY_REQUESTS: "tooManyRequests",
  VERIFICATION_FAILED: "captchaFailed",
  MISSING_RESPONSE: "captchaMissing",
  SESSION_NOT_FRESH: "confirmPassword",
  SESSION_EXPIRED: "confirmPassword",
  INVALID_NAME: "invalidName",
  AUTH_CANCELLED: "passkeyCancelled",
  UNAUTHORIZED: "sessionEnded",
  FAILED_TO_VERIFY_REGISTRATION: "passkeyAddFailed",
  PASSKEY_NOT_FOUND: "passkeyNotFound",
  ACCOUNT_SUSPENDED: "accountSuspended",
  SIGNUPS_CLOSED: "signupsClosed",
  DISPOSABLE_EMAIL: "disposableEmail",
  ACCOUNT_EXISTS: "accountExists",
  SUBSCRIPTION_NOT_ENDED: "subscriptionNotEnded",
};

const CAPTCHA_CODES = new Set(["VERIFICATION_FAILED", "MISSING_RESPONSE"]);

/** The arguments every `auth.errors` message may use. */
const VALUES = { min: PASSWORD_RULES.min, max: PASSWORD_RULES.max };

/**
 * Turn a Better Auth client error into copy (in `t`'s language) and the
 * field it belongs to.
 */
export function describeAuthError(
  error: { code?: string; status?: number; message?: string } | null,
  t: AuthErrorTranslator,
): { error: string; field?: string } {
  const code = error?.code ?? "";
  const key = MESSAGE_KEYS[code];
  if (!key) {
    return {
      error: t(error?.status === 429 ? "tooManyRequests" : "generic", VALUES),
    };
  }
  const message = t(key, VALUES);
  if (CAPTCHA_CODES.has(code)) {
    return { error: message, field: "captcha" };
  }
  if (code === "ACCOUNT_SUSPENDED") {
    // Not a field: the sign-in page shows it as its own notice.
    return { error: message, field: "account" };
  }
  if (code.startsWith("PASSWORD_")) {
    return { error: message, field: "password" };
  }
  return { error: message };
}

/** `describeAuthError` in the page's language, for a client component. */
export function useDescribeAuthError() {
  const t = useTranslations("auth.errors");
  return (error: { code?: string; status?: number; message?: string } | null) =>
    describeAuthError(error, t);
}
