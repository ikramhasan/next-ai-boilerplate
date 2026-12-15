/*
 * Email addresses of invited people. Pure and client-safe.
 *
 * Recipients are matched against a signed-in account's verified address,
 * so both sides go through `normalizeShareEmail`: trimmed and lower-cased,
 * nothing else (no `+tag` or dot folding: those are different mailboxes as
 * far as we can know).
 */

/** The stored, compared form of an address. */
export function normalizeShareEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * The addresses to invite from what the owner typed: normalised, empty
 * ones dropped, duplicates removed (first occurrence kept), and the owner's
 * own address left out.
 */
export function normalizeShareEmails(
  emails: readonly string[],
  ownerEmail: string,
): string[] {
  const owner = normalizeShareEmail(ownerEmail);
  const seen = new Set<string>();
  for (const raw of emails) {
    const email = normalizeShareEmail(raw);
    if (email.length > 0 && email !== owner) {
      seen.add(email);
    }
  }
  return [...seen];
}
