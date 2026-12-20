import { z } from "zod";
import { messageKey } from "@/i18n/keys";

/*
 * Waitlist addresses. Pure and client-safe.
 *
 * An invitation is matched against the address an account is created
 * with, so both sides go through `normalizeWaitlistEmail`: trimmed and
 * lower-cased, nothing else (Better Auth lower-cases the address it
 * stores the same way; no `+tag` or dot folding).
 */

/** The stored, compared form of an address. */
export function normalizeWaitlistEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** An address as typed, to its stored form. Messages are message keys. */
export const waitlistEmailSchema = z
  .string(messageKey("auth.errors.invalidEmail"))
  .trim()
  .max(254, messageKey("auth.errors.invalidEmail"))
  .pipe(z.email(messageKey("auth.errors.invalidEmail")))
  .transform(normalizeWaitlistEmail);
