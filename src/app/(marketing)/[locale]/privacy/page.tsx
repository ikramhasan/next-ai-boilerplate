import type { Metadata } from "next";
import { ArticleView } from "@/components/marketing/article-view";
import { LEGAL_DOCUMENTS } from "@/content/legal/documents";
import Privacy from "@/content/legal/privacy.mdx";
import { readArticle } from "@/lib/site/documents";
import { publicMetadata } from "@/lib/site/metadata";

const { title, description, updatedAt } = LEGAL_DOCUMENTS.privacy;

export const metadata: Metadata = publicMetadata({
  path: "/privacy",
  title,
  description,
});

export default function PrivacyPage() {
  const { headings } = readArticle("legal/privacy");
  return (
    <ArticleView title={title} updatedAt={updatedAt} headings={headings}>
      <Privacy />
    </ArticleView>
  );
}
