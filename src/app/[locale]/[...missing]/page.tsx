import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { NotFoundView } from "@/components/not-found-view";
import { HIDDEN_NOT_FOUND_PATH } from "@/request-guard/guard";

/*
 * Every URL without a page. The proxy rewrites all of them (and the admin
 * area, for anyone who may not see it) to one path, `/<locale>/_not-a-route`,
 * with status 404, so this is the not-found page in the visitor's
 * language: the same response whatever URL was asked for, prerendered as
 * full HTML (a `notFound()` here would prerender an empty error shell that
 * only renders in the browser). Never link here.
 */

export function generateStaticParams() {
  return [{ missing: [HIDDEN_NOT_FOUND_PATH.slice(1)] }];
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("notFound"), robots: { index: false } };
}

export default function MissingPage() {
  return <NotFoundView />;
}
