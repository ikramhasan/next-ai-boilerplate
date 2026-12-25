import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BlogView } from "@/components/marketing/blog-view";
import { JsonLd } from "@/components/marketing/json-ld";
import { siteConfig } from "@/config/site";
import { POSTS } from "@/content/blog/posts";
import { publicMetadata } from "@/lib/site/metadata";
import { blogData } from "@/lib/site/structured-data";

async function words() {
  const t = await getTranslations("marketing.blog");
  return {
    title: t("title"),
    description: t("description", { appName: siteConfig.name }),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  return publicMetadata({ path: "/blog", ...(await words()) });
}

export default async function BlogPage() {
  const { title, description } = await words();
  return (
    <>
      <JsonLd data={blogData(title, description, POSTS)} />
      <BlogView posts={POSTS} />
    </>
  );
}
