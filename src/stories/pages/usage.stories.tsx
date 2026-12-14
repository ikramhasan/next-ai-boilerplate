import type { ReactNode } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import { UsageDashboard } from "@/components/usage/usage-dashboard";
import {
  UsagePageFrame,
  UsagePageHeader,
} from "@/components/usage/usage-page-header";
import { UsageDashboardSkeleton } from "@/components/usage/usage-skeleton";
import { atCap, noUsage, typicalMonth } from "@/stories/usage-fixtures";

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <UsagePageFrame>
        <UsagePageHeader />
        {children}
      </UsagePageFrame>
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The usage page (/usage) on its own, as it renders until the app shell wraps it. Switch the viewport to Mobile for 390px.",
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
