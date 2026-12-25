import { useLocale } from "next-intl";
import type { Post } from "@/content/blog/posts";
import type { Locale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { ArticleDate } from "./article-date";

/** Posts as rows: the whole row opens the post. Articles are in English. */
export function PostList({
  posts,
  heading: Heading = "h2",
}: {
  posts: readonly Post[];
  heading?: "h2" | "h3";
}) {
  const locale = useLocale() as Locale;
  return (
    <ul className="flex flex-col divide-y divide-separator-tertiary">
      {posts.map((post) => (
        <li
          key={post.slug}
          className="group relative grid gap-x-8 gap-y-1.5 py-6 sm:grid-cols-[8rem_1fr]"
        >
          <ArticleDate
            date={post.publishedAt}
            locale={locale}
            className="text-muted-foreground text-sm leading-7"
          />
          <div
            lang="en"
            className="flex min-w-0 flex-col gap-1.5 wrap-anywhere"
          >
            <Heading className="text-balance font-semibold text-lg leading-7 tracking-tight">
              <Link
                href={`/blog/${post.slug}`}
                className="rounded underline decoration-transparent decoration-[1.5px] underline-offset-4 outline-none transition-[text-decoration-color] duration-100 after:absolute after:inset-0 focus-visible:focus-ring group-hover:decoration-border-tertiary"
              >
                {post.title}
              </Link>
            </Heading>
            <p className="text-pretty text-muted-foreground leading-relaxed">
              {post.description}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
