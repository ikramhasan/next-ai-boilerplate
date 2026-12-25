import { isPublicPath } from "@/lib/site/paths";
import type { AppPagePattern } from "./navigation";

/*
 * Every page of the app, as the browser addresses it (no locale). The
 * proxy rewrites a request for one of these to its locale; anything else
 * gets the ordinary 404, the same response for every unknown URL (and for
 * a hidden admin page), whatever its path.
 *
 * Checked by the compiler both ways: an entry that is not a page fails
 * `satisfies`, and a page missing from the list makes `PAGE_ROUTES` a
 * `never`. Add a page here when you add one under `app/[locale]/`.
 */
const LISTED = [
  "/",
  "/admin",
  "/admin/audit",
  "/admin/feedback",
  "/admin/gifts",
  "/admin/referrals",
  "/admin/reports",
  "/admin/revenue",
  "/admin/settings",
  "/admin/usage",
  "/admin/users",
  "/admin/users/[id]",
  "/admin/users/[id]/chats",
  "/admin/users/[id]/chats/[chatId]",
  "/admin/verify",
  "/admin/waitlist",
  "/blog",
  "/blog/[slug]",
  "/chat/[id]",
  "/check-email",
  "/connections",
  "/connections/callback",
  "/connections/mock-authorize",
  "/connections/servers/[id]",
  "/forgot-password",
  "/i/[code]",
  "/redeem/[code]",
  "/privacy",
  "/referrals",
  "/reset-password",
  "/settings",
  "/settings/billing",
  "/settings/billing/mock-checkout",
  "/settings/dictation",
  "/settings/memory",
  "/settings/permissions",
  "/settings/security",
  "/settings/usage",
  "/share/[id]",
  "/shared",
  "/shared/by-me",
  "/sign-in",
  "/sign-in-alert",
  "/sign-in/two-factor",
  "/sign-up",
  "/storyboard",
  "/storyboard/[file]",
  "/storyboard/view/[file]",
  "/terms",
  "/verify-email",
  "/welcome",
] as const satisfies readonly AppPagePattern[];

type Unlisted = Exclude<AppPagePattern, (typeof LISTED)[number]>;

const PAGE_ROUTES: [Unlisted] extends [never] ? readonly string[] : never =
  LISTED;

/** `/chat/[id]` → `^/chat/[^/]+$`. */
function patternToRegExp(pattern: string): RegExp {
  const source = pattern
    .split("/")
    .map((part) =>
      /^\[[^\].]+\]$/.test(part)
        ? "[^/]+"
        : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("/");
  return new RegExp(`^${source}$`);
}

const MATCHERS = PAGE_ROUTES.map(patternToRegExp);

/**
 * Whether `pathname` (no locale, no trailing slash) is one of the pages. A
 * post is one only if it is published: the list is in the code.
 */
export function isPagePath(pathname: string): boolean {
  if (pathname.startsWith("/blog/")) {
    return isPublicPath(pathname);
  }
  return MATCHERS.some((matcher) => matcher.test(pathname));
}
