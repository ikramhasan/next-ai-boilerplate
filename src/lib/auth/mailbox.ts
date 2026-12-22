/*
 * One mailbox, one account. An address has many spellings that deliver to
 * the same inbox: `+tags` everywhere, and at Gmail dots and the
 * `googlemail.com` name too. `mailboxOf` gives them all one form.
 *
 * It is only ever compared, never stored as someone's address, shown or
 * mailed to: the account keeps the address as typed.
 *
 * The database has the same rule (`mailbox_of`, drizzle/0032), which fills
 * `user.mailbox` whoever writes the row. The two must agree:
 * `integration/account-rules.test.ts` compares them. Pure and client-safe.
 */

/** Google ignores dots here, and only here: not on a company's own domain. */
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

export function mailboxOf(email: string): string {
  const lowered = email.trim().toLowerCase();
  const at = lowered.lastIndexOf("@");
  if (at < 0) {
    return lowered;
  }
  let local = lowered.slice(0, at);
  let domain = lowered.slice(at + 1);
  const plus = local.indexOf("+");
  // A leading + is the whole name, not a tag.
  if (plus > 0) {
    local = local.slice(0, plus);
  }
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replaceAll(".", "");
    domain = "gmail.com";
  }
  return `${local}@${domain}`;
}
