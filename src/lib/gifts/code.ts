/*
 * Gift codes (AGENTS.md "Gift codes"), as typed, shown and carried in a
 * link. Pure: the proxy, the pages and the server all use it. The code is
 * worth money, so it is long: 16 of 30 characters are 78 random bits.
 */

/** No 0/O, 1/I/L or U: codes are read aloud and typed. */
export const GIFT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
export const GIFT_CODE_LENGTH = 16;
const GROUP = 4;

const CODE = new RegExp(`^[${GIFT_CODE_ALPHABET}]{${GIFT_CODE_LENGTH}}$`);

/** ` k7m2-9qxr-… ` → `K7M29QXR…`; null when it cannot be a code. */
export function normalizeGiftCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 64) {
    return null;
  }
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return CODE.test(code) ? code : null;
}

/** `K7M29QXR…` → `K7M2-9QXR-…`, as people read and type it. */
export function formatGiftCode(code: string): string {
  return (code.match(new RegExp(`.{1,${GROUP}}`, "g")) ?? []).join("-");
}

const PATH = "/redeem/";

/** The page a code's link opens. */
export function giftPath(code: string): `/redeem/${string}` {
  return `${PATH}${formatGiftCode(code)}`;
}

/** The code in a gift link's path, or null. */
export function giftCodeOfPath(pathname: string): string | null {
  return pathname.startsWith(PATH)
    ? normalizeGiftCode(pathname.slice(PATH.length))
    : null;
}

/**
 * Remembers the last gift link a signed-out browser opened, so signing up
 * days later still ends at it (the proxy sets it and sends sign-in and
 * sign-up on with it; `forgetInvite` in security-plugin.ts removes it).
 */
export const GIFT_COOKIE = "app.gift";
export const GIFT_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;
