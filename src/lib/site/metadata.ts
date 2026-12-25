import type { Metadata } from "next";
import { siteConfig } from "@/config/site";
import { markdownPath } from "./paths";
import { siteUrl } from "./urls";

/**
 * What every public page tells search engines, social cards and agents: its
 * canonical address, its Markdown copy, its image. `image` is a name
 * `src/app/og/[image]/route.tsx` draws.
 */
export function publicMetadata(page: {
  path: string;
  /** Under the site's title template; `absoluteTitle` stands alone. */
  title: string;
  absoluteTitle?: boolean;
  description: string;
  image?: string;
  article?: { publishedAt: string; updatedAt?: string | undefined };
}): Metadata {
  const { path, title, description, article } = page;
  const image = {
    url: siteUrl(`/og/${page.image ?? "site"}.png`),
    width: 1200,
    height: 630,
    alt: title,
  };
  const shared = { title, description, images: [image] };
  return {
    title: page.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: siteUrl(path),
      types: {
        "text/markdown": siteUrl(markdownPath(path)),
        "application/rss+xml": siteUrl("/feed.xml"),
      },
    },
    openGraph: {
      ...shared,
      url: siteUrl(path),
      siteName: siteConfig.name,
      ...(article
        ? {
            type: "article",
            publishedTime: article.publishedAt,
            modifiedTime: article.updatedAt ?? article.publishedAt,
          }
        : { type: "website" }),
    },
    twitter: { ...shared, card: "summary_large_image" },
    robots: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
    // Search for Agents (developers.cloudflare.com/ai-search).
    other: {
      "agent:instructions":
        "Search this site with keywords instead of crawling it. Results are Markdown.",
      "agent:endpoint": `${siteUrl("/.well-known/search")}?q={query}`,
      "agent:method": "GET",
    },
  };
}
