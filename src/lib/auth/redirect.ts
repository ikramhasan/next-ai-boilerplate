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
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    return fallback;
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The page that asks an admin for the passkey check. */
export const ADMIN_VERIFY_PATH = "/admin/verify";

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
