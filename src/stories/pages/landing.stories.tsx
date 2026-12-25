import { LandingView } from "@/components/marketing/landing-view";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { POSTS } from "@/content/blog/posts";

export const stories: StoryFile = {
  description: "What a visitor without an account finds at `/`.",
  layout: "fullscreen",
  stories: [
    {
      name: "Landing page",
      render: () => (
        <MarketingShell>
          <LandingView posts={POSTS.slice(0, 3)} />
        </MarketingShell>
      ),
    },
    {
      name: "No posts yet",
      render: () => (
        <MarketingShell>
          <LandingView posts={[]} />
        </MarketingShell>
      ),
    },
  ],
};
