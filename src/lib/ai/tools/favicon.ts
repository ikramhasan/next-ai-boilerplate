import "server-only";
import { cacheLife } from "next/cache";

/*
 * Site icons for sources, from Google's favicon service, fetched by the
 * server (`/api/favicon`) rather than the browser: the CSP keeps images on
 * our origin, and Google never learns which pages a user's answers cite.
 *
 * Google answers every domain: a site's own icon (200), or a generic globe
 * with a 404 when it knows none. We show the site's initial instead of the
 * globe, so a 404 is "no icon".
 */

const FAVICON_SERVICE = "https://www.google.com/s2/favicons";
/** Twice the largest icon we draw (16px), for high-density screens. */
const FAVICON_SIZE = 32;
const MAX_FAVICON_BYTES = 100_000;
const FAVICON_TIMEOUT_MS = 5000;

/** Raster formats only: an SVG can carry script if opened on its own. */
const FAVICON_TYPES = new Set([
  "image/png",
  "image/x-icon",
  "image/vnd.microsoft.icon",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

export interface Favicon {
  contentType: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** Google moves the request to one of its gstatic hosts; nowhere else. */
function redirectTarget(response: Response): URL {
  const location = response.headers.get("location");
  const target = location ? new URL(location, FAVICON_SERVICE) : null;
  if (
    target?.protocol !== "https:" ||
    !target.hostname.endsWith(".gstatic.com")
  ) {
    throw new Error(
      `favicon service redirected to ${target?.hostname ?? "nowhere"}`,
    );
  }
  return target;
}

async function request(url: URL | string, redirect: RequestRedirect) {
  return fetch(url, {
    redirect,
    signal: AbortSignal.timeout(FAVICON_TIMEOUT_MS),
    headers: { Accept: "image/*" },
  });
}

/**
 * The icon of `domain` (checked with `faviconDomainOf`), or null when the
 * service knows none. Cached for weeks per domain, so Google sees each
 * domain about once; a failure throws and is not cached.
 */
export async function loadFavicon(domain: string): Promise<Favicon | null> {
  "use cache";
  cacheLife("weeks");

  const query = new URLSearchParams({ domain, sz: String(FAVICON_SIZE) });
  let response = await request(`${FAVICON_SERVICE}?${query}`, "manual");
  if (response.status >= 300 && response.status < 400) {
    response = await request(redirectTarget(response), "error");
  }
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`favicon service answered ${response.status}`);
  }
  const contentType =
    response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!FAVICON_TYPES.has(contentType)) {
    await response.body?.cancel();
    return null;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FAVICON_BYTES) {
    return null;
  }
  return { contentType, bytes };
}
