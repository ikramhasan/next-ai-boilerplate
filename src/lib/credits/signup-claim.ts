import { createHmac } from "node:crypto";
import { mailboxOf } from "@/lib/auth/mailbox";

/*
 * The key of an email's sign-up credit claim (`signup_credit_claim`): one
 * sign-up grant per mailbox, however many accounts it opens. Pure: the
 * caller passes the secret (read from `env` inside its function).
 */

/**
 * The form of an address older claims are keyed by: trimmed, lower-cased, and with any `+tag`
 * removed from the local part (`Name+1@X.com` is `name@x.com`).
 */
function normaliseClaimEmail(email: string): string {
  const lowered = email.trim().toLowerCase();
  const at = lowered.lastIndexOf("@");
  if (at < 0) {
    return lowered;
  }
  const local = lowered.slice(0, at);
  const domain = lowered.slice(at + 1);
  const plus = local.indexOf("+");
  return `${plus < 0 ? local : local.slice(0, plus)}@${domain}`;
}

/**
 * The claim keys of an email, each the hex HMAC-SHA256 of a form of the
 * address under `secret`: its mailbox (`mailboxOf`), and, where it differs
 * (Gmail's dots), the form claims were keyed by before, so one made then
 * still counts. Sorted, so concurrent claims lock in one order.
 */
export function signupClaimHashes(email: string, secret: string): string[] {
  const forms = new Set([mailboxOf(email), normaliseClaimEmail(email)]);
  return [...forms]
    .map((form) =>
      createHmac("sha256", secret)
        .update(`signup-credit-claim:${form}`)
        .digest("hex"),
    )
    .sort();
}
