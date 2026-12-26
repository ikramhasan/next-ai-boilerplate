/*
 * The address a sign-up or unverified sign-in just used, kept in this tab's
 * sessionStorage so the check-your-inbox page can show it and resend the
 * link. Never put it in the URL (it would land in logs and history).
 */

const KEY = "auth:pending-email";

export function rememberPendingEmail(email: string) {
  try {
    sessionStorage.setItem(KEY, email.trim().slice(0, 254));
  } catch {
    // Storage disabled: the page falls back to asking for the address.
  }
}

export function readPendingEmail(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Signed in, or out: nobody's sign-up is pending in this tab any more. */
export function forgetPendingEmail() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage disabled: nothing was kept.
  }
}
