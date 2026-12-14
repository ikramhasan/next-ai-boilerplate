import { useState } from "react";
import { ArchivedList } from "@/components/app-shell/archived-dialog";
import {
  ConversationList,
  type ConversationListActions,
  ConversationListSkeleton,
} from "@/components/app-shell/conversation-list";
import { SearchResults } from "@/components/app-shell/search-dialog";
import type { StoryFile } from "@/components/storyboard/types";
import { Command } from "@/components/ui/command";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { ChatListItem } from "@/lib/chat-ui/list-store";
import {
  ARCHIVED_ITEMS,
  FIXTURE_NOW,
  FIXTURE_ZONE,
  LIST_ITEMS,
  WORST_CASE_ITEMS,
} from "@/stories/fixtures/chat-fixtures";

function useListActions(initial: readonly ChatListItem[]) {
  const [items, setItems] = useState(initial);
  const patch = (id: string, change: Partial<ChatListItem>) =>
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
  const actions: ConversationListActions = {
    onRename: (id, title) => patch(id, { title }),
    onPin: (id, pinned) => patch(id, { pinned }),
    onArchive: (id) =>
      setItems((current) => current.filter((item) => item.id !== id)),
    onDelete: (id) =>
      setItems((current) => current.filter((item) => item.id !== id)),
  };
  return { items, actions };
}

function ListStory({ initial }: { initial: readonly ChatListItem[] }) {
  const { items, actions } = useListActions(initial);
  return (
    <SidebarProvider className="min-h-0">
      <div className="w-60 rounded-2xl bg-sidebar px-3 py-2 text-sidebar-foreground">
        <ConversationList
          items={items}
          activeId={items[3]?.id ?? null}
          now={new Date(FIXTURE_NOW)}
          timeZone={FIXTURE_ZONE}
          hasMore={false}
          actions={actions}
          empty={
            <p className="px-2 py-6 text-center text-xs text-muted-foreground">
              Your conversations will show up here.
            </p>
          }
        />
      </div>
    </SidebarProvider>
  );
}

export const stories: StoryFile = {
  description:
    "The sidebar's conversation list: grouped by recency, a spinner while an answer is written, a dot for an unread answer, and a menu to rename inline, pin, archive and delete. Plus the loading skeleton, the archived list and search results (archived matches labelled).",
  layout: "padded",
  stories: [
    { name: "Grouped", render: () => <ListStory initial={LIST_ITEMS} /> },
    {
      name: "Worst case",
      description: "Long, unbreakable, non-Latin and emoji titles.",
      render: () => <ListStory initial={WORST_CASE_ITEMS} />,
    },
    { name: "Empty", render: () => <ListStory initial={[]} /> },
    {
      name: "Loading",
      render: () => (
        <SidebarProvider className="min-h-0">
          <div className="w-60 rounded-2xl bg-sidebar px-3 py-2">
            <ConversationListSkeleton />
          </div>
        </SidebarProvider>
      ),
    },
    {
      name: "Archived",
      render: () => (
        <div className="max-w-md">
          <ArchivedList
            items={ARCHIVED_ITEMS}
            loading={false}
            onOpen={() => undefined}
            onUnarchive={() => undefined}
            onDelete={() => undefined}
            hasMore={false}
            onLoadMore={() => undefined}
          />
        </div>
      ),
    },
    {
      name: "Archived empty",
      render: () => (
        <div className="max-w-md">
          <ArchivedList
            items={[]}
            loading={false}
            onOpen={() => undefined}
            onUnarchive={() => undefined}
            onDelete={() => undefined}
            hasMore={false}
            onLoadMore={() => undefined}
          />
        </div>
      ),
    },
    {
      name: "Search results",
      render: () => (
        <Command shouldFilter={false} className="max-w-lg shadow-overlay">
          <SearchResults
            query="re"
            results={LIST_ITEMS.slice(3, 8)}
            recent={LIST_ITEMS}
            loading={false}
            onSelect={() => undefined}
            onNewChat={() => undefined}
          />
        </Command>
      ),
    },
    {
      name: "Search results with archived",
      description:
        "Archived chats that match come after the active ones, labelled.",
      render: () => (
        <Command shouldFilter={false} className="max-w-lg shadow-overlay">
          <SearchResults
            query="o"
            results={[...LIST_ITEMS.slice(3, 6), ...ARCHIVED_ITEMS]}
            recent={LIST_ITEMS}
            loading={false}
            onSelect={() => undefined}
            onNewChat={() => undefined}
          />
        </Command>
      ),
    },
  ],
};
