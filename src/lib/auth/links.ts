import "server-only";
import { env } from "@/env";
import { returnPathFrom, withReturnPath } from "@/lib/auth/return-path";

/*
 * Absolute links for emails, built only from BETTER_AUTH_URL. A request's
 * Host or X-Forwarded-Host never decides where an email link points, so an
 * attacker cannot get us to mail a victim a link to their own server.
 */

// Read on use, not on import: `next build` loads this without the runtime
// environment.
const origin = () => new URL(env.BETTER_AUTH_URL).origin;

/**
 * Verification lands on Better Auth, which then redirects to our page.
 *
 * With a return path, the page's address carries it as one encoded `next`
 * parameter: `callbackURL=/verify-email?status=ok&next=%2Fshare%2F…`, itself
 * encoded once more as a query value of this link. Better Auth decodes the
 * outer layer, redirects to the callback as is (appending `&error=…` on
 * failure), and our page decodes `next` back to `/share/…`, so the
 * value `safeRedirectPath` sees has real slashes and survives any `?`, `&`
 * or `#` of its own. An invalid return path gives the plain link.
 */
export function verifyEmailUrl(token: string, next?: string | null): string {
  const url = new URL("/api/auth/verify-email", origin());
  url.searchParams.set("token", token);
  url.searchParams.set(
    "callbackURL",
    withReturnPath("/verify-email?status=ok", returnPathFrom(next)),
  );
  return url.toString();
}

/**
 * The `callbackURL` a request sent along, read back from the link Better
 * Auth built for `sendVerificationEmail` (it puts it there encoded). Not
 * trusted: `verifyEmailUrl` validates it. Only its value is used; the link's
 * origin and token are not.
 */
export function callbackFromVerificationUrl(url: string): string | null {
  try {
    return new URL(url).searchParams.get("callbackURL");
  } catch {
    return null;
  }
}

/** Straight to our reset page; it posts the token to Better Auth. */
export function resetPasswordUrl(token: string): string {
  const url = new URL("/reset-password", origin());
  url.searchParams.set("token", token);
  return url.toString();
}

/** A user's invite link. */
export function referralUrl(code: string): string {
  return new URL(`/i/${code}`, origin()).toString();
}

export function referralsUrl(): string {
  return new URL("/referrals", origin()).toString();
}

export function signInUrl(): string {
  return new URL("/sign-in", origin()).toString();
}

export function forgotPasswordUrl(): string {
  return new URL("/forgot-password", origin()).toString();
}

/** Where a new-device email's link lands; opening it changes nothing. */
export function signInAlertUrl(token: string): string {
  const url = new URL("/sign-in-alert", origin());
  url.searchParams.set("token", token);
  return url.toString();
}
