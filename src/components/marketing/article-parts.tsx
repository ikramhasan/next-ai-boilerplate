import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { CopyButton } from "./copy-button";

/*
 * What an article can use beyond Markdown (`src/mdx-components.tsx`). Each
 * has its Markdown form in `src/lib/site/mdx-to-markdown.ts`; styles are in
 * `src/app/article.css`.
 */

/** An aside: `<Callout type="warning" title="…">`. */
export function Callout({
  type = "note",
  title,
  children,
}: {
  type?: "note" | "tip" | "warning";
  title?: string;
  children: ReactNode;
}) {
  const t = useTranslations("marketing.article");
  return (
    <aside className="callout" data-type={type}>
      <p>
        <strong>{title ?? t(type)}</strong>
      </p>
      {children}
    </aside>
  );
}

/** A numbered list drawn as steps. */
export function Steps({ children }: { children: ReactNode }) {
  return <div className="steps">{children}</div>;
}

/** Text folded away until asked for. */
export function Details({
  summary,
  children,
}: {
  summary: string;
  children: ReactNode;
}) {
  return (
    <details>
      <summary>{summary}</summary>
      {children}
    </details>
  );
}

/** Added to every code block by `src/content/rehype-article.mts`. */
export function CopyCode() {
  const t = useTranslations("marketing.article");
  return <CopyButton copy={t("copy")} copied={t("copied")} />;
}
