import { siteConfig } from "@/config/site";
import type { Post } from "@/content/blog/posts";
import { siteUrl } from "./urls";

/* schema.org objects for `<JsonLd>`. Each states only what the page shows. */

const ORGANIZATION_ID = siteUrl("/#organization");
const WEBSITE_ID = siteUrl("/#website");

export function landingData(description: string): Record<string, unknown> {
  const { name, email, profiles } = siteConfig.company;
  return {
    "@graph": [
      {
        "@type": "Organization",
        "@id": ORGANIZATION_ID,
        name,
        email,
        url: siteUrl(),
        logo: siteUrl("/icon2.png"),
        ...(profiles.length > 0 ? { sameAs: profiles } : {}),
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: siteConfig.name,
        url: siteUrl(),
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "WebApplication",
        name: siteConfig.name,
        url: siteUrl(),
        description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        publisher: { "@id": ORGANIZATION_ID },
      },
    ],
  };
}

function breadcrumbs(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map(({ name, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: siteUrl(path),
    })),
  };
}

export function blogData(
  title: string,
  description: string,
  posts: readonly Post[],
): Record<string, unknown> {
  return {
    "@type": "Blog",
    name: title,
    description,
    url: siteUrl("/blog"),
    publisher: { "@id": ORGANIZATION_ID },
    blogPost: posts.map((post) => ({
      "@type": "BlogPosting",
      headline: post.title,
      url: siteUrl(`/blog/${post.slug}`),
      datePublished: post.publishedAt,
    })),
  };
}

export function postData(post: Post): Record<string, unknown> {
  const path = `/blog/${post.slug}`;
  const organization = {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: siteConfig.company.name,
    url: siteUrl(),
    logo: { "@type": "ImageObject", url: siteUrl("/icon2.png") },
  };
  return {
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: post.title,
        description: post.description,
        image: siteUrl(`/og/${post.slug}.png`),
        datePublished: post.publishedAt,
        dateModified: post.updatedAt ?? post.publishedAt,
        inLanguage: "en",
        mainEntityOfPage: siteUrl(path),
        author: organization,
        publisher: organization,
      },
      breadcrumbs([
        { name: siteConfig.name, path: "/" },
        { name: "Blog", path: "/blog" },
        { name: post.title, path },
      ]),
    ],
  };
}
