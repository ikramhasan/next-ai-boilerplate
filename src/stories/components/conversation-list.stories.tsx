import { useState } from "react";
import { ArchivedList } from "@/components/app-shell/archived-dialog";
import {
  ConversationList,
  type ConversationListActions,
  ConversationListSkeleton,
} from "@/components/app-shell/conversation-list";
import {
  type SearchResultItem,
  SearchResults,
} from "@/components/app-shell/search-dialog";
import type { StoryFile } from "@/components/storyboard/types";
import { Command } from "@/components/ui/command";
import { SidebarProvider } from "@/components/ui/sidebar";
import type { SnippetSegment } from "@/lib/ai/chat/search-query";
import type { ChatListItem } from "@/lib/chat-ui/chat-list";
import {
  ARCHIVED_ITEMS,
  FIXTURE_NOW,
  FIXTURE_ZONE,
  LIST_ITEMS,
  WORST_CASE_ITEMS,
} from "@/stories/fixtures/chat-fixtures";

/** Some chats shared publicly, some with invited people, among the rest. */
function withSharing(items: readonly ChatListItem[]): ChatListItem[] {
  const pattern: ChatListItem["sharing"][] = [
    "public",
    "restricted",
    null,
    "restricted",
    null,
  ];
  return items.map((item, index) => ({
    ...item,
    sharing: pattern[index % pattern.length] ?? null,
  }));
}

/** A search result whose message matched; `*word*` marks a hit. */
function matched(
  item: ChatListItem,
  text: string,
  options: { role?: "user" | "assistant"; cut?: boolean } = {},
): SearchResultItem {
  const segments: SnippetSegment[] = text
    .split(/(\*[^*]+\*)/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("*") && part.endsWith("*")
        ? { text: part.slice(1, -1), hit: true }
        : { text: part, hit: false },
    );
  return {
    ...item,
    match: {
      messageId: `${item.id}-message`,
      role: options.role ?? "assistant",
      snippet: {
        segments,
        cutStart: options.cut ?? true,
        cutEnd: options.cut ?? true,
      },
    },
  };
}

const titleOnly = (item: ChatListItem): SearchResultItem => ({
  ...item,
  match: null,
});

/** A fixture that must exist (the fixture lists are fixed). */
function nth(list: readonly ChatListItem[], index: number): ChatListItem {
  const item = list[index];
  if (!item) {
    throw new Error(`No fixture item ${index}`);
  }
  return item;
}

const SEARCH_RESULTS: SearchResultItem[] = [
  matched(
    nth(LIST_ITEMS, 3),
    "the *migrations* run before the new code starts, so add columns as nullable",
  ),
  matched(
    nth(LIST_ITEMS, 4),
    "Can you check why the *migration* failed on staging?",
    { role: "user", cut: false },
  ),
  titleOnly(nth(LIST_ITEMS, 5)),
  matched(
    nth(LIST_ITEMS, 6),
    "Short answer: *migrate* first, then deploy. The longer version covers rollbacks, locks and what happens to requests in flight while the schema changes underneath them",
    { cut: false },
  ),
  titleOnly(nth(LIST_ITEMS, 7)),
];

const ARCHIVED_RESULTS: SearchResultItem[] = [
  matched(nth(ARCHIVED_ITEMS, 0), "we rolled the *migration* back by hand"),
  ...ARCHIVED_ITEMS.slice(1).map(titleOnly),
];

const WORST_CASE_RESULTS: SearchResultItem[] = [
  matched(
    nth(WORST_CASE_ITEMS, 0),
    "see *https://example.com/a/very/long/path/with/no/breaks/at/all/because/urls/never/have/any/spaces/in/them/ever?query=and&more=params* for the details",
  ),
  matched(
    nth(WORST_CASE_ITEMS, 1),
    "*مرحبا* بالعالم، هذا مقطع طويل من رسالة باللغة العربية يجب أن يلتف بشكل صحيح",
    { role: "user" },
  ),
  matched(
    nth(WORST_CASE_ITEMS, 2),
    "*東京タワー*の高さは333メートルです。🗼 *東京*スカイツリーは634メートル",
  ),
  matched(nth(WORST_CASE_ITEMS, 3), Array(26).fill("*a*").join(" "), {
    cut: false,
  }),
  ...WORST_CASE_ITEMS.slice(4).map(titleOnly),
];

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
    onShare: () => undefined,
    // The storyboard has no chats to download.
    onExport: () => undefined,
    onRunDetails: () => undefined,
  };
  return { items, actions };
}

function ListStory({
  initial,
  runDetailsLabel,
}: {
  initial: readonly ChatListItem[];
  runDetailsLabel?: string;
}) {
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
          runDetailsLabel={runDetailsLabel}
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
    {
      name: "Shared",
      description:
        "A globe marks a chat anyone with the link can read, two people one shared with invited people. The marker follows the title and never covers the running spinner, the unread dot or the menu button.",
      render: () => <ListStory initial={withSharing(LIST_ITEMS)} />,
    },
    {
      name: "Shared worst case",
      render: () => <ListStory initial={withSharing(WORST_CASE_ITEMS)} />,
    },
    {
      name: "Admin",
      description: "An admin's menu also opens the chat's run details.",
      render: () => (
        <ListStory initial={LIST_ITEMS} runDetailsLabel="Run details" />
      ),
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
            query="migrat"
            results={SEARCH_RESULTS}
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
            query="migrat"
            results={[...SEARCH_RESULTS.slice(0, 3), ...ARCHIVED_RESULTS]}
            recent={LIST_ITEMS}
            loading={false}
            onSelect={() => undefined}
            onNewChat={() => undefined}
          />
        </Command>
      ),
    },
    {
      name: "Search results worst case",
      description:
        "An unbreakable URL, right-to-left and Japanese text, a snippet of nothing but hits, and long titles.",
      render: () => (
        <Command shouldFilter={false} className="max-w-lg shadow-overlay">
          <SearchResults
            query="a"
            results={WORST_CASE_RESULTS}
            recent={LIST_ITEMS}
            loading={false}
            onSelect={() => undefined}
            onNewChat={() => undefined}
          />
        </Command>
      ),
    },
    {
      name: "Search with no matches",
      render: () => (
        <Command shouldFilter={false} className="max-w-lg shadow-overlay">
          <SearchResults
            query="quokka"
            results={[]}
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
