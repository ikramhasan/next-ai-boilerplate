import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";
import { SharedByMeList } from "@/components/share/shared-by-me";
import { SharedChatsTabs } from "@/components/share/shared-chats-shell";
import { SharedListSkeleton } from "@/components/share/shared-list";
import { SharedWithMeList } from "@/components/share/shared-with-me-list";
import type { StoryFile } from "@/components/storyboard/types";
import type { SharedByMeItem } from "@/lib/sharing/types";
import {
  SHARED_BY_ME,
  SHARED_BY_ME_WORST,
  SHARED_WITH_ME,
  SHARED_WITH_ME_WORST,
} from "@/stories/fixtures/share-fixtures";

/**
 * The page's column, title and tabs, without the app shell (the storyboard
 * has the page's one h1).
 */
function Page({ mine, children }: { mine?: boolean; children: ReactNode }) {
  const t = useTranslations("sharing.lists");
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="text-balance font-semibold text-2xl tracking-tight">
        {t("title")}
      </div>
      <SharedChatsTabs activeHref={mine ? "/shared/by-me" : "/shared"} />
      {children}
    </div>
  );
}

/** Stopping takes a moment, then the row goes. */
function ByMe({
  initial,
  publicLinks = true,
  more,
}: {
  initial: SharedByMeItem[];
  publicLinks?: boolean;
  more?: boolean;
}) {
  const [items, setItems] = useState(initial);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  return (
    <Page mine>
      <SharedByMeList
        items={items}
        publicLinks={publicLinks}
        moreHref={more ? "/shared/by-me?show=100" : undefined}
        stopping={stopping}
        onStop={async (item) => {
          setStopping(new Set([item.chatId]));
          await new Promise((resolve) => setTimeout(resolve, 700));
          setStopping(new Set());
          setItems((current) => current.filter((entry) => entry !== item));
        }}
      />
    </Page>
  );
}

export const stories: StoryFile = {
  description:
    "The Shared chats page, from the account menu, in two tabs: chats other people shared with the signed-in user (a dot until opened), and the user's own links, public or for invited people, to open, copy or stop.",
  layout: "padded",
  stories: [
    {
      name: "Shared with me",
      render: () => (
        <Page>
          <SharedWithMeList items={SHARED_WITH_ME} />
        </Page>
      ),
    },
    {
      name: "Shared by me",
      render: () => <ByMe initial={SHARED_BY_ME} more />,
    },
    {
      name: "Shared by me, public links off",
      render: () => <ByMe initial={SHARED_BY_ME} publicLinks={false} />,
    },
    {
      name: "Loading",
      render: () => (
        <Page>
          <SharedListSkeleton />
        </Page>
      ),
    },
    {
      name: "Empty",
      render: () => (
        <div className="flex flex-col gap-10">
          <Page>
            <SharedWithMeList items={[]} />
          </Page>
          <ByMe initial={[]} />
        </div>
      ),
    },
    {
      name: "Worst case",
      description:
        "A 120-character title, a long name, non-Latin text and emoji, untitled chats, one-letter names, 50 people.",
      render: () => (
        <div className="flex flex-col gap-10">
          <Page>
            <SharedWithMeList items={SHARED_WITH_ME_WORST} />
          </Page>
          <ByMe initial={SHARED_BY_ME_WORST} publicLinks={false} />
        </div>
      ),
    },
  ],
};
