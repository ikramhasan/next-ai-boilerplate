import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArticleView } from "@/components/marketing/article-view";
import { JsonLd } from "@/components/marketing/json-ld";
import { findPost, POSTS } from "@/content/blog/posts";
import { readArticle } from "@/lib/site/documents";
import { publicMetadata } from "@/lib/site/metadata";
import { postData } from "@/lib/site/structured-data";

type Props = PageProps<"/[locale]/blog/[slug]">;

const MORE_POSTS = 3;

export function generateStaticParams() {
  return POSTS.map(({ slug }) => ({ slug }));
}

async function postOf(params: Props["params"]) {
  // The proxy already answered 404 for a slug that is not a post.
  return findPost((await params).slug) ?? notFound();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await postOf(params);
  return publicMetadata({
    path: `/blog/${post.slug}`,
    title: post.title,
    description: post.description,
    image: post.slug,
    article: post,
  });
}

export default async function PostPage({ params }: Props) {
  const post = await postOf(params);
  const { headings, readingMinutes } = readArticle(`blog/${post.slug}`);
  const { default: Content } = await import(`@/content/blog/${post.slug}.mdx`);
  return (
    <>
      <JsonLd data={postData(post)} />
      <ArticleView
        title={post.title}
        lead={post.description}
        publishedAt={post.publishedAt}
        updatedAt={post.updatedAt}
        readingMinutes={readingMinutes}
        headings={headings}
        more={POSTS.filter((other) => other !== post).slice(0, MORE_POSTS)}
      >
        <Content />
      </ArticleView>
    </>
  );
}
