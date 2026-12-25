import type { AppHref } from "@/i18n/navigation";
import { safeRedirectPath } from "@/lib/auth/redirect";

/*
 * The "return to" path a signed-out visitor carries through sign-in,
 * sign-up and email verification as `?next=`. Every hop re-validates it
 * from the untrusted value it received; nothing trusts an earlier hop.
 *
 * Safe to import from client and server code.
 */

/** Longer values are dropped rather than carried through an email link. */
export const MAX_RETURN_PATH_LENGTH = 512;

/**
 * A same-origin path worth returning to, or null: invalid values (see
 * `safeRedirectPath`), `/` (the default anyway), over-long values and the
 * verification page itself (which would loop) are no return path.
 */
export function returnPathFrom(value: unknown): string | null {
  const path = safeRedirectPath(value);
  if (
    path === "/" ||
    path.length > MAX_RETURN_PATH_LENGTH ||
    path.startsWith("/verify-email")
  ) {
    return null;
  }
  return path;
}

/** `path` with `next=<returnPath>` added to its query, when there is one. */
export function withReturnPath(
  path: AppHref,
  returnPath: string | null | undefined,
): AppHref {
  if (!returnPath) {
    return path;
  }
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}next=${encodeURIComponent(returnPath)}` as AppHref;
}

/** The visitor came from a link to a shared chat (`/share/<id>`). */
export function isSharedChatReturn(returnPath: string | null): boolean {
  return returnPath?.startsWith("/share/") ?? false;
}

/** The visitor came from a gift link (`/redeem/<code>`). */
export function isGiftReturn(returnPath: string | null): boolean {
  return returnPath?.startsWith("/redeem/") ?? false;
}
