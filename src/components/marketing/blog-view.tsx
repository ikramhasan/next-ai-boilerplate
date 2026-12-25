import { useTranslations } from "next-intl";
import type { Post } from "@/content/blog/posts";
import { PostList } from "./post-list";

export function BlogView({ posts }: { posts: readonly Post[] }) {
  const t = useTranslations("marketing.blog");
  return (
    <div className="mx-auto max-w-5xl px-5 pt-14 sm:px-8 sm:pt-20">
      <h1 className="mb-6 font-semibold text-4xl tracking-tight sm:text-5xl">
        {t("title")}
      </h1>
      <PostList posts={posts} />
    </div>
  );
}
