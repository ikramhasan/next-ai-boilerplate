import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/*
 * Optimistic redirect only: anonymous visitors (no session cookie at all) to
 * signed-in pages go straight to sign-in instead of seeing a loading shell
 * first. This is NOT the security boundary; a forged or revoked cookie gets
 * through here and is stopped by `requireUser()` / `requireApiUser()`, which
 * check the session in the database.
 *
 * The matcher lists signed-in pages explicitly rather than excluding paths,
 * so the proxy never runs for API routes, static assets, or the durable
 * workflow routes under `/.well-known/workflow/` (consuming their request
 * bodies breaks them). Add new signed-in page roots here.
 */

export function proxy(request: NextRequest) {
  if (getSessionCookie(request, { cookiePrefix: "app" })) {
    return NextResponse.next();
  }
  const url = request.nextUrl.clone();
  const next = `${url.pathname}${url.search}`;
  url.pathname = "/sign-in";
  url.search = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/",
    "/chat/:path*",
    "/settings",
    "/settings/:path*",
    "/admin",
    "/admin/:path*",
  ],
};
