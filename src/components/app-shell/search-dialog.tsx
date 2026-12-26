"use client";

import {
  ArchiveIcon,
  MessageSquareIcon,
  PinIcon,
  SquarePenIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command";
import { Spinner } from "@/components/ui/spinner";
import type { SearchMatch } from "@/lib/ai/chat/search-query";
import { type ChatListItem, toListItem } from "@/lib/chat-ui/chat-list";
import { useChatTitle } from "./conversation-list";

/*
 * Search conversations (⌘K / Ctrl+K, or the sidebar's search button). With
 * no query it lists the recent chats the sidebar already has; typing
 * searches titles and message text on the server (debounced,
 * `/api/chats/search`): newest first, matching archived chats after the
 * others, labelled "Archived". A chat whose messages matched shows a
 * snippet with the matched words in bold; Enter opens the chat at that
 * message.
 */

export interface SearchResultItem extends ChatListItem {
  match: SearchMatch | null;
}

function Snippet({ match }: { match: SearchMatch }) {
  const t = useTranslations("shell.search");
  const { segments, cutStart, cutEnd } = match.snippet;
  return (
    <span className="line-clamp-2 text-xs/5 text-muted-foreground">
      {match.role === "user" ? (
        <span className="font-medium">{t("you")} </span>
      ) : null}
      {/* Its own direction: a right-to-left snippet reads, and is cut, from the right. */}
      <span dir="auto">
        {cutStart ? "…" : null}
        {segments.map((segment, index) =>
          segment.hit ? (
            <mark
              // Segments never reorder: the index is their identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              className="bg-transparent font-medium text-foreground"
            >
              {segment.text}
            </mark>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <span key={index}>{segment.text}</span>
          ),
        )}
        {cutEnd ? "…" : null}
      </span>
    </span>
  );
}

function ChatIcon({ item }: { item: ChatListItem }) {
  if (item.archived) {
    return <ArchiveIcon />;
  }
  return item.pinned ? <PinIcon /> : <MessageSquareIcon />;
}

export function SearchResults({
  query,
  results,
  recent,
  loading,
  onSelect,
  onNewChat,
}: {
  query: string;
  results: readonly SearchResultItem[];
  recent: readonly ChatListItem[];
  loading: boolean;
  /** `messageId`: the matching message to scroll to, if any. */
  onSelect: (id: string, messageId?: string) => void;
  onNewChat: () => void;
}) {
  const t = useTranslations("shell.search");
  const chatTitle = useChatTitle();
  const items: readonly SearchResultItem[] = query.trim()
    ? results
    : recent.slice(0, 8).map((item) => ({ ...item, match: null }));
  return (
    <CommandList>
      {query.trim() && !loading ? (
        <CommandEmpty>{t("noMatch", { query: query.trim() })}</CommandEmpty>
      ) : null}
      {!query.trim() ? (
        <CommandGroup heading={t("actions")}>
          <CommandItem value="new-chat" onSelect={onNewChat}>
            <SquarePenIcon />
            {t("newChat")}
          </CommandItem>
        </CommandGroup>
      ) : null}
      {items.length > 0 ? (
        <CommandGroup heading={query.trim() ? t("chats") : t("recent")}>
          {items.map((item) => (
            <CommandItem
              key={item.id}
              value={item.id}
              keywords={[chatTitle(item.title)]}
              onSelect={() => onSelect(item.id, item.match?.messageId)}
              className={item.match ? "items-start" : undefined}
            >
              <ChatIcon item={item} />
              {item.match ? (
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate">{chatTitle(item.title)}</span>
                  <Snippet match={item.match} />
                </span>
              ) : (
                <span className="min-w-0 flex-1 truncate">
                  {chatTitle(item.title)}
                </span>
              )}
              {item.archived ? (
                <CommandShortcut>
                  <Badge variant="soft" color="default" size="sm">
                    {t("archivedBadge")}
                  </Badge>
                </CommandShortcut>
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
      ) : null}
      {loading ? (
        <div className="flex justify-center py-3" aria-hidden="true">
          <Spinner size="sm" className="text-muted-foreground" />
        </div>
      ) : null}
    </CommandList>
  );
}

type RawResult = Parameters<typeof toListItem>[0] & {
  match: SearchMatch | null;
};

/** How long to wait when the server is still busy with an earlier term. */
const BUSY_RETRY_MS = 1000;

async function searchFor(
  term: string,
  signal: AbortSignal,
  retry = true,
): Promise<{ items: RawResult[] }> {
  const response = await fetch(
    `/api/chats/search?${new URLSearchParams({ q: term })}`,
    { signal },
  );
  if (response.status === 503 && retry) {
    await new Promise((resolve) => setTimeout(resolve, BUSY_RETRY_MS));
    signal.throwIfAborted();
    return searchFor(term, signal, false);
  }
  return response.ok ? response.json() : { items: [] };
}

function useSearch(query: string, open: boolean) {
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const term = query.trim();
  useEffect(() => {
    if (!(open && term)) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchFor(term, controller.signal)
        .then((body) => {
          setResults(
            body.items.map((item) => ({
              ...toListItem(item),
              match: item.match,
            })),
          );
          setLoading(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLoading(false);
          }
        });
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, open]);
  return { results, loading };
}

export function SearchDialog({
  open,
  onOpenChange,
  recent,
  onSelect,
  onNewChat,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recent: readonly ChatListItem[];
  onSelect: (id: string, messageId?: string) => void;
  onNewChat: () => void;
}) {
  const t = useTranslations("shell.search");
  const [query, setQuery] = useState("");
  const { results, loading } = useSearch(query, open);
  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setQuery("");
        }
      }}
      title={t("title")}
      description={t("description")}
    >
      <Command shouldFilter={false} loop>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder={t("placeholder")}
          aria-label={t("label")}
        />
        <SearchResults
          query={query}
          results={results}
          recent={recent}
          loading={loading}
          onSelect={(id, messageId) => {
            onOpenChange(false);
            setQuery("");
            onSelect(id, messageId);
          }}
          onNewChat={() => {
            onOpenChange(false);
            onNewChat();
          }}
        />
      </Command>
    </CommandDialog>
  );
}
