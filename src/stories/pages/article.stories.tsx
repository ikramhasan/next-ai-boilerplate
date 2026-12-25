import { ArticleView } from "@/components/marketing/article-view";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { POSTS } from "@/content/blog/posts";
import Formatting from "@/stories/fixtures/formatting.mdx";

const HEADINGS = [
  { id: "text", text: "Text", depth: 2 },
  { id: "lists", text: "Lists", depth: 3 },
  { id: "code", text: "Code", depth: 2 },
  { id: "tables", text: "Tables", depth: 2 },
  { id: "components", text: "Components", depth: 2 },
] as const;

export const stories: StoryFile = {
  description:
    "Everything an article can contain (`src/stories/fixtures/formatting.mdx`), in the frame of a post.",
  layout: "fullscreen",
  stories: [
    {
      name: "Formatting",
      render: () => (
        <MarketingShell>
          <ArticleView
            title="Everything an article can contain"
            lead="Copy from the source of this page when you write one."
            publishedAt="2026-12-24"
            updatedAt="2026-12-25"
            readingMinutes={12}
            headings={HEADINGS}
            more={POSTS}
          >
            <Formatting />
          </ArticleView>
        </MarketingShell>
      ),
    },
  ],
};
