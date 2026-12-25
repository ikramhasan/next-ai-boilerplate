import type { Metadata } from "next";
import { ArticleView } from "@/components/marketing/article-view";
import { LEGAL_DOCUMENTS } from "@/content/legal/documents";
import Terms from "@/content/legal/terms.mdx";
import { readArticle } from "@/lib/site/documents";
import { publicMetadata } from "@/lib/site/metadata";

const { title, description, updatedAt } = LEGAL_DOCUMENTS.terms;

export const metadata: Metadata = publicMetadata({
  path: "/terms",
  title,
  description,
});

export default function TermsPage() {
  const { headings } = readArticle("legal/terms");
  return (
    <ArticleView title={title} updatedAt={updatedAt} headings={headings}>
      <Terms />
    </ArticleView>
  );
}
