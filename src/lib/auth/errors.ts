import { PASSWORD_RULES } from "@/lib/auth/config";

/*
 * User-facing copy for Better Auth error codes. Messages never say whether
 * an account exists, and never echo server internals. Safe in the browser.
 */

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "That email and password do not match.",
  INVALID_EMAIL: "Enter a valid email address.",
  PASSWORD_TOO_SHORT: `Use at least ${PASSWORD_RULES.min} characters.`,
  PASSWORD_TOO_LONG: `Use ${PASSWORD_RULES.max} characters or fewer.`,
  PASSWORD_COMPROMISED:
    "This password appears in a known data breach. Choose a different one.",
  INVALID_PASSWORD: "That password is not correct.",
  INVALID_TOKEN: "This link is invalid or has expired. Request a new one.",
  TOKEN_EXPIRED: "This link has expired. Request a new one.",
  INVALID_CODE: "That code is not correct.",
  INVALID_BACKUP_CODE: "That backup code is not correct.",
  TOTP_ALGORITHM_MISMATCH:
    "Your authenticator app produced an incompatible code. Try a different app.",
  ACCOUNT_TEMPORARILY_LOCKED:
    "Too many incorrect codes. Wait a few minutes and try again.",
  TOO_MANY_REQUESTS: "Too many attempts. Wait a minute and try again.",
  VERIFICATION_FAILED: "The human check failed. Try again.",
  MISSING_RESPONSE: "Complete the human check first.",
  SESSION_NOT_FRESH: "Confirm your password to continue.",
  SESSION_EXPIRED: "Confirm your password to continue.",
  INVALID_NAME: "Enter a name of up to 100 characters.",
  AUTH_CANCELLED: "Passkey sign-in was cancelled.",
  UNAUTHORIZED: "Your session has ended. Sign in again.",
  FAILED_TO_VERIFY_REGISTRATION: "That passkey could not be added.",
  PASSKEY_NOT_FOUND: "That passkey is not registered here.",
  ACCOUNT_SUSPENDED:
    "This account is suspended. Contact support if you think this is a mistake.",
  SIGNUPS_CLOSED: "Sign-ups are closed right now. Try again later.",
};

const CAPTCHA_CODES = new Set(["VERIFICATION_FAILED", "MISSING_RESPONSE"]);

/** Turn a Better Auth client error into copy and the field it belongs to. */
export function describeAuthError(
  error: { code?: string; status?: number; message?: string } | null,
): { error: string; field?: string } {
  const code = error?.code ?? "";
  if (error?.status === 429 && !MESSAGES[code]) {
    return { error: MESSAGES.TOO_MANY_REQUESTS ?? "" };
  }
  const message = MESSAGES[code];
  if (!message) {
    return { error: "Something went wrong. Try again." };
  }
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
