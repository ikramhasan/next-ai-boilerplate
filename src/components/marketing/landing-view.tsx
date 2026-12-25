import { useTranslations } from "next-intl";
import type { Post } from "@/content/blog/posts";
import { Link } from "@/i18n/navigation";
import { LANDING_FEATURES } from "@/lib/site/landing";
import { LandingDemo } from "./landing-demo";
import { START_BUTTON } from "./marketing-shell";
import { PostList } from "./post-list";

export function LandingView({ posts }: { posts: readonly Post[] }) {
  const t = useTranslations("marketing");
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-24 px-5 sm:gap-32 sm:px-8">
      <section className="flex flex-col items-center pt-16 text-center sm:pt-24">
        <h1 className="max-w-3xl text-balance font-semibold text-4xl leading-[1.1] tracking-tight sm:text-6xl sm:leading-[1.05]">
          {t("home.title")}
        </h1>
        <p className="mt-6 max-w-xl text-pretty text-lg text-muted-foreground leading-relaxed">
          {t("home.description")}
        </p>
        <Link
          href="/sign-up"
          prefetch={false}
          className={`${START_BUTTON} mt-8 h-12 px-7 text-base`}
        >
          {t("nav.start")}
        </Link>
        <div className="mt-16 w-full sm:mt-20">
          <LandingDemo />
        </div>
      </section>

      <section aria-labelledby="features">
        <h2 id="features" className="sr-only">
          {t("home.features.title")}
        </h2>
        <ul className="grid gap-x-12 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {LANDING_FEATURES.map((key) => (
            <li key={key} className="flex flex-col gap-2">
              <h3 className="font-semibold text-lg tracking-tight">
                {t(`home.features.${key}.title`)}
              </h3>
              <p className="text-pretty text-muted-foreground leading-relaxed">
                {t(`home.features.${key}.text`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {posts.length > 0 ? (
        <section aria-labelledby="from-the-blog">
          <h2
            id="from-the-blog"
            className="mb-2 font-semibold text-2xl tracking-tight"
          >
            {t("home.blog")}
          </h2>
          <PostList posts={posts} heading="h3" />
        </section>
      ) : null}
    </div>
  );
}
