import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";
import { env } from "@/env";
import { localeOfRequest } from "@/i18n/config";
import { isPagePath } from "@/i18n/page-routes";
import { canEnterAdminArea } from "@/lib/auth/session";
import { billingEnabled, billingMocked } from "@/lib/billing/config";
import {
  connectionsEnabled,
  connectionsMocked,
} from "@/lib/connections/config";
import { isDictationEnabled } from "@/lib/dictation/config";
import {
  GIFT_COOKIE,
  GIFT_COOKIE_MAX_AGE,
  giftCodeOfPath,
  giftPath,
  normalizeGiftCode,
} from "@/lib/gifts/code";
import { previewGift } from "@/lib/gifts/store";
import { log } from "@/lib/log";
import { mcpServersEnabled } from "@/lib/mcp/config";
import {
  REFERRAL_COOKIE,
  REFERRAL_COOKIE_MAX_AGE,
  referralCodeOfPath,
} from "@/lib/referrals/code";
import { prefersMarkdown } from "@/lib/site/accept";
import {
  HOME_LINKS,
  isPublicPath,
  LANDING_PATH,
  markdownRoute,
  pageOfMarkdownPath,
} from "@/lib/site/paths";
import { HIDDEN_API_PATH, HIDDEN_NOT_FOUND_PATH } from "@/request-guard/guard";

/*
 * Seven jobs, none of them the security boundary:
 *
 * 1. Language: every page lives under `app/[locale]/`, while URLs never
 *    carry the language. Each page request is rewritten to its locale
 *    (`/settings` → `/bn/settings`): the visitor's saved choice (the
 *    locale cookie), else their browser's `Accept-Language`
 *    (`src/i18n/config.ts`). A request that is not for a page
 *    (`src/i18n/page-routes.ts`; prefixed paths like `/en/settings`
 *    included) is rewritten to the one not-found path, so every unknown
 *    URL gets the same 404, whatever its path.
 *
 * 2. Signed-in pages: anonymous visitors (no session cookie at all) go
 *    straight to sign-in instead of seeing a loading shell first. A forged
 *    or revoked cookie gets through here and is stopped by `requireUser()`
 *    / `requireApiUser()`, which check the session in the database.
 *
 * 3. Pages of an optional feature that is off (connections without a
 *    key or the mock, dictation settings without dictation, billing,
 *    referrals and admin revenue without a key or the mock) get the same 404 as an
 *    unknown URL.
 *
 * 4. The admin area: anyone who may not enter it (anonymous, a normal
 *    user, banned, unverified) gets the app's ordinary 404, the very
 *    response an unknown URL gets, for page loads, RSC requests,
 *    prefetches and server-action POSTs alike, so the area does not reveal
 *    that it exists. The decision comes from `canEnterAdminArea`
 *    (`session.ts`, the same database read and predicate as every page).
 *    This is an extra layer: every admin page still calls `requireAdmin()`
 *    and every admin action, route and data function checks for itself
 *    (a server action can be posted to any path, which this never sees).
 *    The admin API (`/api/admin/*`) likewise answers them like any API path
 *    without a route, whatever the method.
 *
 * 5. Invite links (`/i/<code>`): the code is remembered in a cookie for the
 *    sign-up, which may be days later (a page cannot set one). Whose code
 *    it is, if anyone's, is looked up when the account is created.
 *
 * 6. The public site (`src/lib/site/paths.ts`): `/` is the landing page for
 *    a visitor without a session cookie and the app for everyone else, and
 *    a public page answers in Markdown at its `.md` address or for
 *    `Accept: text/markdown`.
 *
 * 7. Gift links (`/redeem/<code>`): a signed-out visitor's code is
 *    remembered the same way, and signing in or up without a destination
 *    of its own goes back to it.
 *
 * The matcher leaves out the other API routes, Next.js's assets, the public site's
 * files (robots.txt, sitemaps, llms.txt, the feed, social images) and the
 * durable workflow routes under `/.well-known/` (consuming their request
 * bodies breaks them).
 */

const SESSION_COOKIE = { cookiePrefix: "app" } as const;

function isAdminPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/");
}

/** Pages that need a session (the admin area is handled on its own). */
function isSignedInPath(pathname: string): boolean {
  return (
    pathname.startsWith("/chat/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/shared" ||
    pathname.startsWith("/shared/") ||
    pathname === "/referrals" ||
    // The callback checks for itself, and must run signed out too: it takes
    // back a connection someone made through another person's link.
    (isConnectionsPath(pathname) && pathname !== "/connections/callback")
  );
}

function isConnectionsPath(pathname: string): boolean {
  return pathname === "/connections" || pathname.startsWith("/connections/");
}

/**
 * A page of an optional feature that is off in this deployment, read per
 * request: the ordinary 404, like a URL without a page. The pages check
 * for themselves too.
 */
function isSwitchedOff(pathname: string): boolean {
  if (pathname === "/connections/mock-authorize") {
    return !connectionsMocked();
  }
  if (pathname === "/settings/dictation") {
    return !isDictationEnabled();
  }
  if (pathname === "/settings/billing/mock-checkout") {
    return !billingMocked();
  }
  if (
    pathname === "/settings/billing" ||
    pathname === "/referrals" ||
    pathname === "/admin/revenue" ||
    pathname === "/admin/referrals"
  ) {
    return !billingEnabled();
  }
  if (pathname.startsWith("/connections/servers/")) {
    return !mcpServersEnabled();
  }
  if (pathname === "/connections") {
    return !(connectionsEnabled() || mcpServersEnabled());
  }
  return isConnectionsPath(pathname) && !connectionsEnabled();
}

/**
 * The not-found page (`app/[locale]/[...missing]`), the same for every URL
 * without a page, in whatever form the request asked for (HTML, RSC, a
 * prefetch, a server action). The request guard makes it a 404 and removes
 * the headers that would show it was a rewrite.
 */
function notFound(request: NextRequest, locale: string): NextResponse {
  return NextResponse.rewrite(
    new URL(`/${locale}${HIDDEN_NOT_FOUND_PATH}`, request.url),
  );
}

/** The page, rendered in `locale`, at the same URL. */
function inLocale(request: NextRequest, locale: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${url.pathname === "/" ? "" : url.pathname}`;
  return NextResponse.rewrite(url);
}

/** The page a code's link opens, the code remembered; the last one wins. */
function withCodes(request: NextRequest, response: NextResponse): NextResponse {
  const { pathname } = request.nextUrl;
  const remember = (name: string, code: string | null, maxAge: number) => {
    if (code) {
      response.cookies.set(name, code, {
        path: "/",
        maxAge,
        sameSite: "lax",
        httpOnly: true,
        secure: env.BETTER_AUTH_URL.startsWith("https:"),
      });
    }
  };
  remember(
    REFERRAL_COOKIE,
    referralCodeOfPath(pathname),
    REFERRAL_COOKIE_MAX_AGE,
  );
  // Someone signed in redeems it on the spot.
  if (!getSessionCookie(request, SESSION_COOKIE)) {
    remember(GIFT_COOKIE, giftCodeOfPath(pathname), GIFT_COOKIE_MAX_AGE);
  }
  return response;
}

async function giftStillWorks(
  code: string,
  request: NextRequest,
): Promise<boolean> {
  try {
    const gift = await previewGift(code, null, request.headers);
    // Too many looked up from here: not known to be dead, and its page asks
    // again.
    return gift.ok || gift.reason === "busy";
  } catch (error) {
    // Signing in must not depend on it.
    log.error("[proxy] gift check failed", error);
    return false;
  }
}

/**
 * Where a visitor who opened a gift link earlier signs in or up, so that
 * they end at the gift; null when they have none, it no longer works, or
 * they are on their way somewhere already.
 */
async function towardsGift(request: NextRequest): Promise<URL | null> {
  const { pathname, searchParams } = request.nextUrl;
  if (
    !(pathname === "/sign-up" || pathname === "/sign-in") ||
    searchParams.has("next")
  ) {
    return null;
  }
  const code = normalizeGiftCode(request.cookies.get(GIFT_COOKIE)?.value);
  if (!(code && (await giftStillWorks(code, request)))) {
    return null;
  }
  const url = request.nextUrl.clone();
  url.searchParams.set("next", giftPath(code));
  return url;
}

/**
 * The public site's answer, or null when the request is not for it. `Vary`
 * is for the Markdown answers; the request guard sets the pages'.
 */
function publicSite(request: NextRequest, locale: string): NextResponse | null {
  const { pathname } = request.nextUrl;
  const markdownPage = pageOfMarkdownPath(pathname);
  if (markdownPage) {
    return NextResponse.rewrite(
      new URL(markdownRoute(markdownPage), request.url),
    );
  }
  // At `/` someone signed in finds the app.
  const isHome = pathname === "/";
  if (
    !isPublicPath(pathname) ||
    (isHome && getSessionCookie(request, SESSION_COOKIE))
  ) {
    return null;
  }
  const headers = new Headers({ Vary: isHome ? "Accept, Cookie" : "Accept" });
  if (isHome) {
    headers.set("Link", HOME_LINKS);
  }
  const target = prefersMarkdown(request.headers.get("accept"))
    ? markdownRoute(pathname)
    : `/${locale}${isHome ? LANDING_PATH : pathname}`;
  return NextResponse.rewrite(new URL(target, request.url), { headers });
}

async function mayEnterAdminArea(request: NextRequest): Promise<boolean> {
  if (!getSessionCookie(request, SESSION_COOKIE)) {
    return false;
  }
  try {
    return await canEnterAdminArea(request.headers);
  } catch (error) {
    // Fail closed: the pages would fail the same lookup.
    log.error("[proxy] admin check failed", error);
    return false;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    // Only the admin API gets here (the matcher below).
    return (await mayEnterAdminArea(request))
      ? NextResponse.next()
      : NextResponse.rewrite(new URL(HIDDEN_API_PATH, request.url));
  }
  const locale = localeOfRequest(request.headers);
  const site = publicSite(request, locale);
  if (site) {
    return site;
  }
  if (!isPagePath(pathname) || isSwitchedOff(pathname)) {
    return notFound(request, locale);
  }
  if (isAdminPath(pathname)) {
    return (await mayEnterAdminArea(request))
      ? inLocale(request, locale)
      : notFound(request, locale);
  }
  if (isSignedInPath(pathname) && !getSessionCookie(request, SESSION_COOKIE)) {
    const url = request.nextUrl.clone();
    const next = `${url.pathname}${url.search}`;
    url.pathname = "/sign-in";
    url.search = `?next=${encodeURIComponent(next)}`;
    return NextResponse.redirect(url);
  }
  const gift = await towardsGift(request);
  if (gift) {
    return NextResponse.redirect(gift);
  }
  return withCodes(request, inLocale(request, locale));
}

export const config = {
  matcher: [
    "/api/admin/:path*",
    // Everything but API routes, Next.js's own files, `/.well-known/`
    // (the workflow routes), the favicon, the install manifest with its
    // icons (`src/app/manifest.ts`), and the public site's files.
    "/((?!api/|_next/|\\.well-known/|og/|favicon\\.ico$|manifest\\.webmanifest$|(?:apple-)?icon\\d*\\.png$|robots\\.txt$|sitemap\\.(?:xml|md)$|llms(?:-full)?\\.txt$|feed\\.xml$).*)",
  ],
};
