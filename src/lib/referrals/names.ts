import { MAX_REFERRER_NAME_CHARS } from "./limits";

/* How one side of a referral is named to the other. Pure. */

/** Could be read as, or turned into, a link, an address or a number to call. */
const LINK_LIKE = /[@:/\\]|\.[\p{L}\p{N}]{2,}|\p{N}{3}/u;

/**
 * The first name, short; empty when it could pass for a link. Strangers
 * read it, in pages and emails that come from us, so it must not be able to
 * carry a message: the words around an empty one say "a friend".
 */
export function firstNameOf(name: string): string {
  const [first = ""] = name.trim().split(/\s+/);
  return LINK_LIKE.test(first)
    ? ""
    : [...first].slice(0, MAX_REFERRER_NAME_CHARS).join("");
}

/** `sara@gmail.com` → `s•••@gmail.com`: to recognise, not to learn. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${[...email.slice(0, at)][0] ?? ""}•••${email.slice(at)}`;
}
