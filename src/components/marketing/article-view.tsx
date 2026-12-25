import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { IsoDate, Post } from "@/content/blog/posts";
import type { Locale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import type { Heading } from "@/lib/site/mdx-to-markdown";
import { ArticleDate, formatIsoDate } from "./article-date";
import { PostList } from "./post-list";

/** Two entries are not worth a list. */
const MIN_CONTENTS = 3;

/**
 * Marks the section being read, where the browser can. Inline because the
 * build's CSS parser does not know `:target-current` yet and warns about it.
 */
const CURRENT_SECTION =
  ".article-contents{scroll-target-group:auto}.article-contents a:target-current{color:var(--foreground)}";

function Contents({ headings }: { headings: readonly Heading[] }) {
  const t = useTranslations("marketing.blog");
  return (
    <nav
      aria-labelledby="contents"
      className="article-contents sticky top-24 max-h-[calc(100dvh-8rem)] self-start overflow-y-auto text-sm max-xl:hidden"
    >
      <style>{CURRENT_SECTION}</style>
      <div>
        <p id="contents" className="mb-2 font-medium">
          {t("contents")}
        </p>
        <ul lang="en" className="flex flex-col">
          {headings.map((heading) => (
            <li key={heading.id}>
              <a
                href={`#${heading.id}`}
                className={`block text-pretty rounded py-1.5 text-muted-foreground leading-snug outline-none transition-colors duration-100 hover:text-foreground focus-visible:focus-ring ${heading.depth === 3 ? "ps-4" : ""}`}
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** A blog post or a legal page: the frame around an article's MDX. */
export function ArticleView({
  title,
  lead,
  publishedAt,
  updatedAt,
  readingMinutes,
  headings,
  more = [],
  children,
}: {
  title: string;
  /** Shown under a post's title. */
  lead?: string;
  publishedAt?: IsoDate;
  updatedAt?: IsoDate | undefined;
  readingMinutes?: number;
  headings: readonly Heading[];
  /** Other posts, listed at the end. */
  more?: readonly Post[];
  children: ReactNode;
}) {
  const t = useTranslations("marketing");
  const locale = useLocale() as Locale;
  return (
    <div className="mx-auto grid max-w-3xl px-5 pt-14 sm:px-8 sm:pt-20 xl:max-w-5xl xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-x-16">
      <article className="min-w-0">
        <header className="mb-10">
          <h1
            lang="en"
            className="text-balance wrap-anywhere font-semibold text-4xl leading-[1.1] tracking-tight sm:text-5xl"
          >
            {title}
          </h1>
          {lead ? (
            <p
              lang="en"
              className="mt-5 text-pretty text-lg text-muted-foreground leading-relaxed"
            >
              {lead}
            </p>
          ) : null}
          <p className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-sm">
            {publishedAt ? (
              <ArticleDate date={publishedAt} locale={locale} />
            ) : null}
            {updatedAt ? (
              <time dateTime={updatedAt}>
                {t("article.updated", {
                  date: formatIsoDate(updatedAt, locale),
                })}
              </time>
            ) : null}
            {readingMinutes ? (
              <span>{t("blog.minutes", { minutes: readingMinutes })}</span>
            ) : null}
          </p>
        </header>
        <div lang="en" className="article">
          {children}
        </div>
      </article>
      {headings.length >= MIN_CONTENTS ? (
        <Contents headings={headings} />
      ) : null}
      {more.length > 0 ? (
        <section aria-labelledby="more-posts" className="mt-20 xl:col-start-1">
          <h2 id="more-posts" className="font-semibold text-2xl tracking-tight">
            <Link
              href="/blog"
              className="rounded outline-none focus-visible:focus-ring"
            >
              {t("blog.more")}
            </Link>
          </h2>
          <PostList posts={more} heading="h3" />
        </section>
      ) : null}
    </div>
  );
}
