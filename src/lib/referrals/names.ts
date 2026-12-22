import { MAX_REFERRER_NAME_CHARS } from "./limits";

/* How one side of a referral is named to the other. Pure. */

/** The first name, short: strangers read it. */
export function firstNameOf(name: string): string {
  const [first = ""] = name.trim().split(/\s+/);
  return [...first].slice(0, MAX_REFERRER_NAME_CHARS).join("");
}

/** `sara@gmail.com` → `s•••@gmail.com`: to recognise, not to learn. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${[...email.slice(0, at)][0] ?? ""}•••${email.slice(at)}`;
}
