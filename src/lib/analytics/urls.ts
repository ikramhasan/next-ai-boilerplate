/*
 * URLs as analytics may see them. Ours carry chat and share ids, and the
 * tokens of reset, verification and invitation links; an outside referrer
 * can carry anything. Kept: the page's pattern, the campaign parameters,
 * and an outside site's origin.
 */

const ID_SEGMENT = /^(?=.*\d)[\w-]{12,}$/;
const CAMPAIGN =
  /^(?:utm_(?:source|medium|campaign|term|content)|gclid|fbclid)$/;
const MAX_CAMPAIGN_VALUE = 100;

/** `/chat/0197…` → `/chat/[id]`. */
export function safePath(pathname: string): string {
  return pathname
    .split("/")
    .map((part) => (ID_SEGMENT.test(part) ? "[id]" : part))
    .join("/");
}

/** Requests and assets, which are not pages. */
const NOT_A_PAGE = /^\/(?:api|_next)\//;

/** A path, or only that it is a page we do not report on. */
function pagePath(pathname: string): string {
  return NOT_A_PAGE.test(pathname) || isTrackedPage(pathname)
    ? safePath(pathname)
    : "/[other]";
}

export function safeUrl(value: string, ownOrigin: string): string {
  if (value.startsWith("/")) {
    return pagePath(value.split(/[?#]/, 1)[0] ?? "/");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // `$direct` and the like.
    return value.startsWith("$") ? value : "";
  }
  if (url.origin !== ownOrigin) {
    return url.origin === "null" ? "" : `${url.origin}/`;
  }
  const kept = new URLSearchParams();
  for (const [name, parameter] of url.searchParams) {
    if (CAMPAIGN.test(name)) {
      kept.set(name, parameter.slice(0, MAX_CAMPAIGN_VALUE));
    }
  }
  const query = kept.size > 0 ? `?${kept}` : "";
  return `${url.origin}${pagePath(url.pathname)}${query}`;
}

/*
 * The pages the browser reports on. An allow-list: a page not named here
 * (a shared chat's, whose viewer is not its owner, and every page that is
 * not a normal user's) sends nothing and is never recorded. Never name an
 * unlisted page here: this ships to every browser.
 */
const TRACKED_PAGES =
  /^\/(?:|welcome|blog(?:\/[^/]+)?|privacy|terms|chat\/[^/]+|settings(?:\/[^/]+)?|shared(?:\/by-me)?|referrals|connections|sign-in(?:\/two-factor)?|sign-up|check-email|verify-email|forgot-password|reset-password)$/;

export function isTrackedPage(pathname: string): boolean {
  return TRACKED_PAGES.test(pathname);
}

/** Signed out: whoever this browser last knew is not who is here. */
const SIGNED_OUT_PAGES =
  /^\/(?:sign-in(?:\/two-factor)?|sign-up|check-email|verify-email|forgot-password|reset-password)$/;

export function isSignedOutPage(pathname: string): boolean {
  return SIGNED_OUT_PAGES.test(pathname);
}

const URL_KEY = /url|pathname|referrer$|href/i;
const URL_VALUE = /^https?:\/\//i;
const MAX_DEPTH = 8;

/**
 * Every URL in an event, at any depth: the SDK nests raw ones (a web vital
 * carries the page's inside each metric) and even uses them as keys
 * (heatmaps). Too deep to follow is left out.
 */
function clean(
  value: unknown,
  key: string,
  own: string,
  depth: number,
): unknown {
  if (typeof value === "string") {
    return URL_VALUE.test(value) || URL_KEY.test(key)
      ? safeUrl(value, own)
      : value;
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => clean(entry, key, own, depth + 1));
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [
      URL_VALUE.test(name) ? safeUrl(name, own) : name,
      clean(entry, name, own, depth + 1),
    ]),
  );
}

export function safeUrlProperties(
  properties: Record<string, unknown>,
  ownOrigin: string,
): Record<string, unknown> {
  return clean(properties, "", ownOrigin, 0) as Record<string, unknown>;
}
