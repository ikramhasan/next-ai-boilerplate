import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import {
  SharedWithMeList,
  SharedWithMeSkeleton,
} from "@/components/share/shared-with-me-list";
import type { StoryFile } from "@/components/storyboard/types";
import {
  SHARED_WITH_ME,
  SHARED_WITH_ME_WORST,
} from "@/stories/fixtures/share-fixtures";

/**
 * The page's column and title, without the app shell (the storyboard has
 * the page's one h1).
 */
function Page({ children }: { children: ReactNode }) {
  const t = useTranslations("sharing.withMe");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="text-balance font-semibold text-2xl tracking-tight">
        {t("title")}
      </div>
      {children}
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "The Shared with me page, from the account menu: chats other people shared with the signed-in user, who shared each and when, a dot until it is opened. Each row opens the shared page.",
  layout: "padded",
  stories: [
    {
      name: "Filled",
      render: () => (
        <Page>
          <SharedWithMeList items={SHARED_WITH_ME} />
        </Page>
      ),
    },
    {
      name: "Loading",
      render: () => (
        <Page>
          <SharedWithMeSkeleton />
        </Page>
      ),
    },
    {
      name: "Empty",
      render: () => (
        <Page>
          <SharedWithMeList items={[]} />
        </Page>
      ),
    },
    {
      name: "Worst case",
      description:
        "A 120-character title, a long name, non-Latin text and emoji, untitled chats, one-letter names.",
      render: () => (
        <Page>
          <SharedWithMeList items={SHARED_WITH_ME_WORST} />
        </Page>
      ),
    },
  ],
};
