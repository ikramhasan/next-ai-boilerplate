import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { JsonLd } from "@/components/marketing/json-ld";
import { LandingView } from "@/components/marketing/landing-view";
import { siteConfig } from "@/config/site";
import { POSTS } from "@/content/blog/posts";
import { publicMetadata } from "@/lib/site/metadata";
import { landingData } from "@/lib/site/structured-data";

/*
 * The landing page: `/` for anyone without a session (`src/proxy.ts`),
 * and `/welcome` for everyone, canonical `/`.
 */

const LATEST_POSTS = 3;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("marketing.home");
  return publicMetadata({
    path: "/",
    title: t("metaTitle", { appName: siteConfig.name }),
    absoluteTitle: true,
    description: t("description"),
  });
}

export default async function LandingPage() {
  const t = await getTranslations("marketing.home");
  return (
    <>
      <JsonLd data={landingData(t("description"))} />
      <LandingView posts={POSTS.slice(0, LATEST_POSTS)} />
    </>
  );
}
