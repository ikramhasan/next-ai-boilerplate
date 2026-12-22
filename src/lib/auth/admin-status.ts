/*
 * The admin predicate and the ban rule, as pure functions. Only
 * `src/lib/auth/session.ts` calls them, with facts it has just read from
 * Postgres for the current request; nothing else decides who is an admin.
 * (`passkeyChangeRule` is the passkey plugin's, through
 * `admin-verification.ts`.)
 */

/** What the database says about the signed-in account, right now. */
export interface AccountFacts {
  /** A row in the `admin` table (granted by the CLI). */
  inAdminTable: boolean;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  /** An active (unexpired) row in `user_ban`. */
  banned: boolean;
}

export interface AdminStatus {
  /** Admin power for this request. */
  isAdmin: boolean;
  /**
   * Granted, but two-factor is off: no admin power until they enable it.
   * The UI uses this to tell them so.
   */
  adminNeedsTwoFactor: boolean;
}

/**
 * Admin power needs all of: a grant, a verified email, no active ban, and
 * two-factor on. (A valid session is the caller's precondition.)
 */
export function adminStatus(facts: AccountFacts): AdminStatus {
  const eligible = facts.inAdminTable && facts.emailVerified && !facts.banned;
  return {
    isAdmin: eligible && facts.twoFactorEnabled,
    adminNeedsTwoFactor: eligible && !facts.twoFactorEnabled,
  };
}

/**
 * How long one passkey check opens the admin area to a session: fixed from
 * the check, not extended by use. After it the area asks again.
 */
export const ADMIN_VERIFICATION_WINDOW_MS = 15 * 60 * 1000;

/** Clock skew tolerated for a check stamped slightly in the future. */
const CLOCK_SKEW_MS = 60_000;

/**
 * Where an admin (`isAdmin`) stands with the admin area on this session:
 * `open` after a passkey check in the last 15 minutes, `needs-verification`
 * when they have a passkey but no recent check, `needs-passkey` when they
 * have none to check with.
 */
export type AdminArea = "open" | "needs-passkey" | "needs-verification";

export function adminAreaStatus(
  facts: { hasPasskey: boolean; verifiedAt: Date | null },
  now: number = Date.now(),
): AdminArea {
  if (!facts.hasPasskey) {
    return "needs-passkey";
  }
  const verified = facts.verifiedAt?.getTime();
  if (
    verified === undefined ||
    Number.isNaN(verified) ||
    verified > now + CLOCK_SKEW_MS ||
    now - verified >= ADMIN_VERIFICATION_WINDOW_MS
  ) {
    return "needs-verification";
  }
  return "open";
}

/** How long the password and code proved to add a first passkey count. */
export const ADMIN_ENROLMENT_WINDOW_MS = 10 * 60 * 1000;

function withinWindow(time: Date | null, windowMs: number, now: number) {
  const at = time?.getTime();
  return (
    at !== undefined &&
    !Number.isNaN(at) &&
    at <= now + CLOCK_SKEW_MS &&
    now - at < windowMs
  );
}

/**
 * Whether a session may add or remove a passkey (`security-plugin.ts`),
 * since a passkey is what opens the admin area:
 *
 * - `account`: not in the `admin` table; the account's usual rule (a fresh
 *   session) applies.
 * - `unlocked`: an admin account with passkeys whose session passed the
 *   passkey check in the last 15 minutes: only a passkey it already has
 *   adds or removes one (the fresh-session rule applies too).
 * - `enrolling`: an admin account without a passkey whose session proved
 *   the password and the two-factor code for it in the last 10 minutes
 *   (`confirmAdminEnrolment`).
 * - `refused`: any other admin account.
 */
export type PasskeyChangeRule =
  "account" | "unlocked" | "enrolling" | "refused";

export function passkeyChangeRule(
  facts: {
    inAdminTable: boolean;
    hasPasskey: boolean;
    verifiedAt: Date | null;
    enrolmentConfirmedAt: Date | null;
  },
  now: number = Date.now(),
): PasskeyChangeRule {
  if (!facts.inAdminTable) {
    return "account";
  }
  if (facts.hasPasskey) {
    return adminAreaStatus(facts, now) === "open" ? "unlocked" : "refused";
  }
  return withinWindow(
    facts.enrolmentConfirmedAt,
    ADMIN_ENROLMENT_WINDOW_MS,
    now,
  )
    ? "enrolling"
    : "refused";
}

/** A ban is active until it expires; one without an end never does. */
export function isBanActive(
  ban: { expiresAt: Date | null } | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!ban) {
    return false;
  }
  return ban.expiresAt === null || ban.expiresAt.getTime() > now.getTime();
}
