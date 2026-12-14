/*
 * The admin predicate and the ban rule, as pure functions. Only
 * `src/lib/auth/session.ts` calls them, with facts it has just read from
 * Postgres for the current request; nothing else decides who is an admin.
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
