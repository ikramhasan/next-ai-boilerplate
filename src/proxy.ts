import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { canEnterAdminArea } from "@/lib/auth/session";
import { HIDDEN_NOT_FOUND_PATH } from "@/request-guard/guard";

/*
 * Two jobs, neither of them the security boundary:
 *
 * 1. Signed-in pages: anonymous visitors (no session cookie at all) go
 *    straight to sign-in instead of seeing a loading shell first. A forged
 *    or revoked cookie gets through here and is stopped by `requireUser()`
 *    / `requireApiUser()`, which check the session in the database.
 *
 * 2. The admin area: anyone who may not enter it (anonymous, a normal
 *    user, banned, unverified) gets the app's ordinary 404, the very
 *    response an unknown URL gets, for page loads, RSC requests,
 *    prefetches and server-action POSTs alike, so the area does not reveal
 *    that it exists. The decision comes from `canEnterAdminArea`
 *    (`session.ts`, the same database read and predicate as every page).
 *    This is an extra layer: every admin page still calls `requireAdmin()`
 *    and every admin action, route and data function checks for itself
 *    (a server action can be posted to any path, which this never sees).
 *
 * The matcher lists paths explicitly rather than excluding some, so the
 * proxy never runs for API routes, static assets, or the durable workflow
 * routes under `/.well-known/workflow/` (consuming their request bodies
 * breaks them). Add new signed-in page roots here.
 */

const SESSION_COOKIE = { cookiePrefix: "app" } as const;

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/**
 * Rewritten to a path no route answers, Next.js renders its not-found
 * response exactly as for any unknown URL, in whatever form the request
 * asked for (HTML, RSC, a prefetch, a server action). The request guard
 * removes the headers that would show it was a rewrite.
 */
function notFound(request: NextRequest): NextResponse {
  return NextResponse.rewrite(new URL(HIDDEN_NOT_FOUND_PATH, request.url));
}

async function mayEnterAdminArea(request: NextRequest): Promise<boolean> {
  if (!getSessionCookie(request, SESSION_COOKIE)) {
    return false;
  }
  try {
    return await canEnterAdminArea(request.headers);
  } catch (error) {
    // Fail closed: the pages would fail the same lookup.
    console.error("[proxy] admin check failed", error);
    return false;
  }
}

export async function proxy(request: NextRequest) {
  if (isAdminPath(request.nextUrl.pathname)) {
    return (await mayEnterAdminArea(request))
      ? NextResponse.next()
      : notFound(request);
  }
  if (getSessionCookie(request, SESSION_COOKIE)) {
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
