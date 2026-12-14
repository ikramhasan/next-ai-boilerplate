/**
 * "Sudo mode": sensitive changes that do not ask for the password in the
 * same request. A stolen session cookie alone cannot pass either check.
 *
 * - `isSessionFresh` (adding or removing a passkey): a session that was
 *   created, or confirmed with the password, within the last 10 minutes.
 *   Creating a session takes a credential (password, a passkey with user
 *   verification, Google), and a session cannot be minted from another
 *   one (`createSession` on passkey registration is refused,
 *   `security-plugin.ts`), so a cookie cannot renew this window.
 * - `isPasswordConfirmed` (admin actions): only an explicit password
 *   confirmation (`reauthenticatedAt`, set by `confirmPassword`) in the
 *   last 10 minutes. Session age never counts: a passkey sign-in, or any
 *   other way of getting a new session, is not a password.
 */
export const SUDO_WINDOW_MS = 10 * 60 * 1000;

function toTime(value: unknown): number | null {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === "string" || typeof value === "number") {
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? null : time;
  }
  return null;
}

function withinWindow(time: number, now: number): boolean {
  return now - time < SUDO_WINDOW_MS && time <= now + 60_000;
}

export function isSessionFresh(
  session: { createdAt: unknown; reauthenticatedAt?: unknown },
  now = Date.now(),
): boolean {
  const latest = Math.max(
    toTime(session.createdAt) ?? 0,
    toTime(session.reauthenticatedAt) ?? 0,
  );
  return withinWindow(latest, now);
}

/** The password was re-entered on this session in the last 10 minutes. */
export function isPasswordConfirmed(
  session: { reauthenticatedAt?: unknown },
  now = Date.now(),
): boolean {
  const confirmed = toTime(session.reauthenticatedAt);
  return confirmed !== null && withinWindow(confirmed, now);
}
