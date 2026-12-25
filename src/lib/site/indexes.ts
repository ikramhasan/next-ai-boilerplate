import "server-only";
import { siteConfig } from "@/config/site";
import { POSTS } from "@/content/blog/posts";
import {
  describeDocument,
  documentBody,
  type PublicDocument,
  publicDocuments,
} from "./documents";
import { markdownPath } from "./paths";
import { siteUrl } from "./urls";

/* The site's indexes for agents and feed readers, all from one list. */

function entry({ path, title, description }: PublicDocument): string {
  return `- [${title}](${siteUrl(markdownPath(path))}): ${description}`;
}

/** llmstxt.org: what the site is, and where its text is as Markdown. */
export function llmsTxt(): string {
  const home = describeDocument("/");
  const documents = publicDocuments();
  const posts = documents.filter(({ path }) => path.startsWith("/blog/"));
  const pages = documents.filter((document) => !posts.includes(document));
  return `# ${siteConfig.name}

> ${home.description}

Every page here is also Markdown: add \`.md\` to its address, or send \`Accept: text/markdown\`. To find something, fetch \`${siteUrl("/.well-known/search")}?q={query}\`. The app itself needs a person's account: ${siteUrl("/sign-up")}

## Pages

${pages.map(entry).join("\n")}

## Blog

${posts.map(entry).join("\n")}

## Optional

- [Everything in one file](${siteUrl("/llms-full.txt")}): the full text of every page above
`;
}

export function llmsFullTxt(): string {
  const pages = publicDocuments().map(
    ({ path, title }) =>
      `# ${title}\n\nURL: ${siteUrl(path)}\n\n${documentBody(path)}`,
  );
  return `${pages.join("\n\n---\n\n")}\n`;
}

export function sitemapMarkdown(): string {
  return `# Sitemap of ${siteConfig.name}

${publicDocuments().map(entry).join("\n")}
`;
}

function xml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function rssFeed(): string {
  const blog = describeDocument("/blog");
  const items = POSTS.map((post) => {
    const url = siteUrl(`/blog/${post.slug}`);
    return `    <item>
      <title>${xml(post.title)}</title>
      <link>${url}</link>
      <guid>${url}</guid>
      <pubDate>${new Date(post.publishedAt).toUTCString()}</pubDate>
      <description>${xml(post.description)}</description>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(`${siteConfig.name} blog`)}</title>
    <link>${siteUrl("/blog")}</link>
    <description>${xml(blog.description)}</description>
    <language>en</language>
    <atom:link href="${siteUrl("/feed.xml")}" rel="self" type="application/rss+xml"/>
${items.join("\n")}
  </channel>
</rss>
`;
}
