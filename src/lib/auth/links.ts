import "server-only";
import { env } from "@/env";

/*
 * Absolute links for emails, built only from BETTER_AUTH_URL. A request's
 * Host or X-Forwarded-Host never decides where an email link points, so an
 * attacker cannot get us to mail a victim a link to their own server.
 */

// Read on use, not on import: `next build` loads this without the runtime
// environment.
const origin = () => new URL(env.BETTER_AUTH_URL).origin;

/** Verification lands on Better Auth, which then redirects to our page. */
export function verifyEmailUrl(token: string): string {
  const url = new URL("/api/auth/verify-email", origin());
  url.searchParams.set("token", token);
  url.searchParams.set("callbackURL", "/verify-email?status=ok");
  return url.toString();
}

/** Straight to our reset page; it posts the token to Better Auth. */
export function resetPasswordUrl(token: string): string {
  const url = new URL("/reset-password", origin());
  url.searchParams.set("token", token);
  return url.toString();
}

export function forgotPasswordUrl(): string {
  return new URL("/forgot-password", origin()).toString();
}
