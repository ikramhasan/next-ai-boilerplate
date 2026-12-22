/*
 * Invite codes (AGENTS.md "Referrals"), as made, typed and carried. Pure:
 * the proxy, the pages and the server all use it.
 */

/** No 0/O, 1/I/L or U: codes are read aloud and typed. */
export const REFERRAL_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const REFERRAL_CODE_LENGTH = 8;

const CODE = new RegExp(
  `^[${REFERRAL_CODE_ALPHABET}]{${REFERRAL_CODE_LENGTH}}$`,
);

/** ` k7m2-9qxr ` → `K7M29QXR`; null when it cannot be a code. */
export function normalizeReferralCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64) {
    return null;
  }
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return CODE.test(code) ? code : null;
}

/** The code in an invite link's path (`/i/<code>`), or null. */
export function referralCodeOfPath(pathname: string): string | null {
  return pathname.startsWith("/i/")
    ? normalizeReferralCode(pathname.slice("/i/".length))
    : null;
}

/**
 * Remembers the last invite link this browser opened, until someone signs
 * in here (`forgetInvite`, security-plugin.ts). It holds only the code, which is no secret and proves nothing.
 */
export const REFERRAL_COOKIE = "app.invite";
export const REFERRAL_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/** The code in a `Cookie` header, or null. */
export function referralCodeOfCookies(header: string | null): string | null {
  for (const pair of header?.split(";") ?? []) {
    const [name, value] = pair.trim().split("=");
    if (name === REFERRAL_COOKIE) {
      return normalizeReferralCode(value);
    }
  }
  return null;
}
