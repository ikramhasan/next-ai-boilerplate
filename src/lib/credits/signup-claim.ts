import { createHmac } from "node:crypto";

/*
 * The key of an email's sign-up credit claim (`signup_credit_claim`): one
 * sign-up grant per mailbox, however many accounts it opens. Pure: the
 * caller passes the secret (read from `env` inside its function).
 */

/**
 * The address as a mailbox: trimmed, lower-cased, and with any `+tag`
 * removed from the local part (`Name+1@X.com` is `name@x.com`).
 */
export function normaliseClaimEmail(email: string): string {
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

/** Hex HMAC-SHA256 of the normalised email under `secret`. */
export function signupClaimHash(email: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(`signup-credit-claim:${normaliseClaimEmail(email)}`)
    .digest("hex");
}
