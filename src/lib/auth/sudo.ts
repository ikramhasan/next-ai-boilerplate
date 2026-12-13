/**
 * "Sudo mode": sensitive changes that do not ask for the password in the
 * same request (adding or removing a passkey) need a session that was
 * created, or confirmed with the password, within the last 10 minutes. A
 * stolen session cookie alone cannot pass this.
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

export function isSessionFresh(
  session: { createdAt: unknown; reauthenticatedAt?: unknown },
  now = Date.now(),
): boolean {
  const latest = Math.max(
    toTime(session.createdAt) ?? 0,
    toTime(session.reauthenticatedAt) ?? 0,
  );
  return now - latest < SUDO_WINDOW_MS && latest <= now + 60_000;
}
