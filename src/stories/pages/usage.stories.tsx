import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import {
  UsagePageFrame,
  UsagePageHeader,
} from "@/components/usage/usage-page-header";
import { UsageDashboardSkeleton } from "@/components/usage/usage-skeleton";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import { atCap, noUsage, typicalMonth } from "@/stories/usage-fixtures";

function Page({ children }: { children: ReactNode }) {
  return (
    <AppStoryFrame>
      <UsagePageFrame>
        <UsagePageHeader />
        {children}
      </UsagePageFrame>
    </AppStoryFrame>
  );
}

export const stories: StoryFile = {
  description:
    "The usage dashboard (now shown on admin pages) in the app shell, with its header bar. Switch the viewport to Mobile for 390px (the header's button opens the sidebar).",
  layout: "fullscreen",
  stories: [
    {
      name: "Typical month",
      render: () => (
        <Page>
          <UsageDashboard {...typicalMonth} />
        </Page>
      ),
    },
    {
      name: "At the limit",
      render: () => (
        <Page>
          <UsageDashboard {...atCap} />
        </Page>
      ),
    },
    {
      name: "No usage yet",
      render: () => (
        <Page>
          <UsageDashboard {...noUsage} />
        </Page>
      ),
    },
    {
      name: "Loading",
      render: () => (
        <Page>
          <UsageDashboardSkeleton />
        </Page>
      ),
    },
  ],
};
