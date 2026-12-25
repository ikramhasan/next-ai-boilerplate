import { BlogView } from "@/components/marketing/blog-view";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { POSTS, type Post } from "@/content/blog/posts";

const WORST: Post[] = [
  {
    slug: "asking-before-acting",
    title:
      "A title that goes on much longer than any editor should have allowed, with Donaudampfschifffahrtsgesellschaftskapitän in it",
    description: "And a description that says everything twice. "
      .repeat(6)
      .trim(),
    publishedAt: "2026-09-30",
  },
  {
    slug: "answers-that-survive-a-crash",
    title: "Hi",
    description: "Short.",
    publishedAt: "2026-01-01",
  },
];

export const stories: StoryFile = {
  description: "The list of posts, newest first.",
  layout: "fullscreen",
  stories: [
    {
      name: "Blog",
      render: () => (
        <MarketingShell>
          <BlogView posts={POSTS} />
        </MarketingShell>
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <MarketingShell>
          <BlogView posts={WORST} />
        </MarketingShell>
      ),
    },
  ],
};
