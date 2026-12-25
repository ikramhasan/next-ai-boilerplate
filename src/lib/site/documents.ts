import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { siteConfig } from "@/config/site";
import { findPost, POSTS } from "@/content/blog/posts";
import { LEGAL_DOCUMENTS } from "@/content/legal/documents";
import { env } from "@/env";
import { getServerTranslator } from "@/i18n/server";
import { LANDING_FEATURES } from "./landing";
import { type ArticleText, mdxToMarkdown } from "./mdx-to-markdown";
import { isPublicPath, markdownPath, PUBLIC_PATHS } from "./paths";
import { siteUrl } from "./urls";

/*
 * The public pages as data: what each is called, when it changed, and its
 * text as Markdown. One source for the Markdown copies, llms.txt, both
 * sitemaps and search, so none can list a page another misses.
 *
 * Always English, the language articles are written in.
 */

export interface PublicDocument {
  path: string;
  title: string;
  description: string;
  updatedAt: string | null;
}

const legal = Object.values(LEGAL_DOCUMENTS);

export function describeDocument(path: string): PublicDocument {
  const t = getServerTranslator("en", "marketing");
  const post = path.startsWith("/blog/")
    ? findPost(path.slice("/blog/".length))
    : undefined;
  if (post) {
    return {
      path,
      title: post.title,
      description: post.description,
      updatedAt: post.updatedAt ?? post.publishedAt,
    };
  }
  const document = legal.find(({ slug }) => `/${slug}` === path);
  if (document) {
    return { ...document, path };
  }
  if (path === "/blog") {
    return {
      path,
      title: t("blog.title"),
      description: t("blog.description", { appName: siteConfig.name }),
      updatedAt: POSTS[0]?.updatedAt ?? POSTS[0]?.publishedAt ?? null,
    };
  }
  return {
    path: "/",
    title: siteConfig.name,
    description: t("home.description"),
    updatedAt: null,
  };
}

export function publicDocuments(): PublicDocument[] {
  return PUBLIC_PATHS.map(describeDocument);
}

const articles = new Map<string, ArticleText>();

/**
 * An article's text, from its source: `blog/<slug>`, `legal/<slug>`. Read
 * synchronously and kept: it never changes while a build runs, so the pages
 * made of it are static for good, with nothing to revalidate. Only search
 * reads it in production (`outputFileTracingIncludes`, next.config.ts).
 */
export function readArticle(file: string): ArticleText {
  const known = articles.get(file);
  if (known) {
    return known;
  }
  const article = mdxToMarkdown(
    readFileSync(join(process.cwd(), "src/content", `${file}.mdx`), "utf8"),
  );
  // `next dev` reads it again, so an edit shows.
  if (env.NODE_ENV === "production") {
    articles.set(file, article);
  }
  return article;
}

function landingMarkdown(): string {
  const t = getServerTranslator("en", "marketing");
  return [
    t("home.description"),
    "## What it does",
    LANDING_FEATURES.map(
      (key) =>
        `- **${t(`home.features.${key}.title`)}**: ${t(`home.features.${key}.text`)}`,
    ).join("\n"),
    `[${t("nav.start")}](${siteUrl("/sign-up")})`,
  ].join("\n\n");
}

function blogMarkdown(): string {
  return POSTS.map(
    (post) =>
      `- [${post.title}](${siteUrl(markdownPath(`/blog/${post.slug}`))}) (${post.publishedAt}): ${post.description}`,
  ).join("\n");
}

/** A page's text, without its title. `path` is a public one. */
export function documentBody(path: string): string {
  if (!isPublicPath(path)) {
    throw new Error(`Not a public page: ${path}`);
  }
  if (path === "/") {
    return landingMarkdown();
  }
  if (path === "/blog") {
    return blogMarkdown();
  }
  const file = path.startsWith("/blog/") ? path.slice(1) : `legal${path}`;
  return readArticle(file).markdown;
}

/** The whole Markdown copy of a page, as its `.md` address answers. */
export function documentMarkdown(path: string): string {
  const { title, description, updatedAt } = describeDocument(path);
  return `---
title: ${JSON.stringify(title)}
description: ${JSON.stringify(description)}
url: ${siteUrl(path)}
${updatedAt ? `last_updated: ${updatedAt}\n` : ""}agent:
  instructions: "Search this site with keywords instead of crawling it. Results are Markdown."
  endpoint: "${siteUrl("/.well-known/search")}?q={query}"
  method: "GET"
---

# ${title}

${documentBody(path)}

## Sitemap

Every page of this site: [sitemap.md](${siteUrl("/sitemap.md")})
`;
}
