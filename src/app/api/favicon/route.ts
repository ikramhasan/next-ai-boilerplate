import { env } from "@/env";
import { loadFavicon } from "@/lib/ai/tools/favicon";
import { faviconDomainOf } from "@/lib/ai/tools/web-urls";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import { localOnly, log } from "@/lib/log";

/*
 * `GET /api/favicon?domain=news.example.com`: a source's site icon
 * (`src/lib/ai/tools/favicon.ts`), for signed-in users.
 *
 * Every answer the page can't use is an empty 204, not an error status: the
 * image fails quietly and the chip shows the site's initial, with nothing in
 * the console. That covers anonymous visitors (the storyboard), the rate
 * limit, the mock (`AI_MOCK`, no network), a site without an icon and a
 * failing service.
 */

/** A long chat can show a few hundred sources; the browser caches them. */
const FAVICON_RATE_LIMIT = { window: 600, max: 600 };
const WEEK_SECONDS = 7 * 24 * 60 * 60;

function noIcon(cacheSeconds = 0): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control":
        cacheSeconds > 0 ? `private, max-age=${cacheSeconds}` : "no-store",
    },
  });
}

export async function GET(request: Request): Promise<Response> {
  const domain = faviconDomainOf(
    new URL(request.url).searchParams.get("domain"),
  );
  if (!domain) {
    return new Response(null, {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }
  const user = await getCurrentUser();
  if (!user || env.AI_MOCK) {
    return noIcon();
  }
  const limit = await consumeRateLimit(
    `favicon:${user.id}`,
    FAVICON_RATE_LIMIT,
  );
  if (!limit.allowed) {
    return noIcon();
  }
  let favicon: Awaited<ReturnType<typeof loadFavicon>>;
  try {
    favicon = await loadFavicon(domain);
  } catch (error) {
    log.warn("[favicon] lookup failed", localOnly(domain), error);
    return noIcon();
  }
  if (!favicon) {
    return noIcon(WEEK_SECONDS);
  }
  return new Response(favicon.bytes, {
    headers: {
      "Content-Type": favicon.contentType,
      "Cache-Control": `private, max-age=${WEEK_SECONDS}`,
      "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Content-Type-Options": "nosniff",
      Vary: "Cookie",
    },
  });
}
