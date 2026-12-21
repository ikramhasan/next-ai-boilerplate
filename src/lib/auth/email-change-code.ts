import "server-only";
import {
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

/*
 * The one-time codes of an email change (`email-change.ts`). Pure, apart
 * from the randomness: kept apart so the binding rules have unit tests.
 *
 * A code is six random digits. Only an HMAC of it is stored, keyed by the
 * app's secret and bound to everything the code may confirm: the user, the
 * session that asked, the stage (current address or new) and both
 * addresses. A fresh salt per code means a resent code replaces the old one
 * even for the same request, and a code for one stage never passes another.
 */

export type CodeBinding = {
  userId: string;
  sessionId: string;
  stage: "current" | "new";
  currentEmail: string;
  newEmail: string;
};

const CODE_DIGITS = 6;

/** Six random digits, leading zeros kept. */
export function generateCode(): string {
  return String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, "0");
}

function mac(secret: string, salt: string, binding: CodeBinding, code: string) {
  return createHmac("sha256", secret)
    .update(
      JSON.stringify([
        "email-change",
        salt,
        binding.userId,
        binding.sessionId,
        binding.stage,
        binding.currentEmail,
        binding.newEmail,
        code,
      ]),
    )
    .digest("base64url");
}

/** What is stored for `code`: `<salt>.<hmac>`. */
export function hashCode(
  secret: string,
  binding: CodeBinding,
  code: string,
): string {
  const salt = randomBytes(16).toString("base64url");
  return `${salt}.${mac(secret, salt, binding, code)}`;
}

/**
 * Whether `code` is the one `stored` was made from, for this binding. A
 * null `stored` (no code was sent) never matches. Constant time in the
 * code's value.
 */
export function codeMatches(
  secret: string,
  stored: string | null,
  binding: CodeBinding,
  code: string,
): boolean {
  if (!stored) {
    return false;
  }
  const [salt, expected] = stored.split(".");
  if (!(salt && expected)) {
    return false;
  }
  const actual = Buffer.from(mac(secret, salt, binding, code));
  const wanted = Buffer.from(expected);
  return actual.length === wanted.length && timingSafeEqual(actual, wanted);
}

/** A typed code in its compared form: digits only, or null. */
export function normalizeCode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${CODE_DIGITS}}$`).test(digits) ? digits : null;
}
