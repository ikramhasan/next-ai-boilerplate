import { POSTS } from "@/content/blog/posts";

/*
 * The public site's addresses: pages anyone may read, that search engines
 * index and agents get as Markdown. Pure: the proxy uses it.
 */

/**
 * The landing page's own route. Visitors get it at `/`, where someone
 * signed in finds the app; here it is for everyone, canonical `/`.
 */
export const LANDING_PATH = "/welcome";

const PAGES: ReadonlySet<string> = new Set([
  "/",
  "/blog",
  "/privacy",
  "/terms",
  ...POSTS.map((post) => `/blog/${post.slug}`),
]);

/** Every public page, in the order an index lists them. */
export const PUBLIC_PATHS: readonly string[] = [...PAGES];

export function isPublicPath(pathname: string): boolean {
  return PAGES.has(pathname);
}

/** `/blog/x` → `/blog/x.md`; the landing page is `/index.md`. */
export function markdownPath(pathname: string): string {
  return pathname === "/" ? "/index.md" : `${pathname}.md`;
}

/** The public page a `.md` address stands for, or null. */
export function pageOfMarkdownPath(pathname: string): string | null {
  if (!pathname.endsWith(".md")) {
    return null;
  }
  const page = pathname === "/index.md" ? "/" : pathname.slice(0, -3);
  return isPublicPath(page) ? page : null;
}

/** Where the Markdown copies are served from (`src/proxy.ts` rewrites). */
export function markdownRoute(pathname: string): string {
  return `/api/markdown${pathname === "/" ? "" : pathname}`;
}

/** RFC 8288 `Link` header of the home page: where an agent goes next. */
export const HOME_LINKS = [
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</index.md>; rel="alternate"; type="text/markdown"',
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
].join(", ");
