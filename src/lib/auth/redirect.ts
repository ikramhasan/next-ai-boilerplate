/**
 * Where to send a user after signing in, from an untrusted `next` /
 * `callbackURL` / `redirect` value. Only same-origin relative paths survive;
 * everything else (absolute URLs, `//host`, backslashes, encoded slashes,
 * control characters, API routes) falls back to `fallback`.
 *
 * Safe to import from client and server code.
 */
export function safeRedirectPath(value: unknown, fallback = "/"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) {
    return fallback;
  }
  // A single leading slash, and never `//` or `/\` (protocol-relative).
  if (!value.startsWith("/") || value.startsWith("//")) {
    return fallback;
  }
  // Backslashes (browsers treat `/\host` like `//host`), any control or
  // whitespace character, and percent-encoded slashes or backslashes that a
  // later decode could turn into one.
  if (/[\\\s]/.test(value) || /%(2f|5c)/i.test(value)) {
    return fallback;
  }
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return fallback;
    }
  }
  let url: URL;
  try {
    url = new URL(value, "http://n.invalid");
  } catch {
    return fallback;
  }
  if (url.origin !== "http://n.invalid") {
    return fallback;
  }
  // Resolving `.` and `..` can leave `//host` where there was none
  // (`/.//host`, `/a/..//host`), which a browser reads as another site.
  if (url.pathname.startsWith("//")) {
    return fallback;
  }
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return fallback;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * A page's path with its query, for `requireAdmin(returnTo)`: the admin
 * comes back from the sign-in or the passkey check to the same filters
 * (and, in a chat, the same message).
 */
export function withSearchParams(
  path: string,
  query: Record<string, string | string[] | undefined>,
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== undefined) {
        params.append(key, item);
      }
    }
  }
  const search = params.toString();
  return search ? `${path}?${search}` : path;
}

/** The page that asks an admin for the passkey check. */
export const ADMIN_VERIFY_PATH = "/admin/verify";

/** `withAdmin`'s answer to an admin whose passkey check ran out. */
export const ADMIN_VERIFY_ERROR = "verify_admin";

/**
 * Where the passkey check sends the admin afterwards: an admin page, never
 * the check itself; anything else is the admin home.
 */
export function adminReturnPath(next: unknown): string {
  const path = typeof next === "string" ? safeRedirectPath(next, "") : "";
  const pathname = path.split(/[?#]/)[0] ?? "";
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  return isAdminPage && pathname !== ADMIN_VERIFY_PATH ? path : "/admin";
}
