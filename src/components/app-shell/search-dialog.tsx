"use client";

import {
  ArchiveIcon,
  MessageSquareIcon,
  PinIcon,
  SquarePenIcon,
} from "lucide-react";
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
import { type ChatListItem, toListItem } from "@/lib/chat-ui/list-store";
import { UNTITLED } from "./conversation-list";

/*
 * Search conversations by title (⌘K / Ctrl+K, or the sidebar's search
 * button). With no query it lists the recent chats the sidebar already has;
 * typing searches the server (debounced): the user's chats first, then
 * matching archived chats, labelled "Archived". Enter opens the chat.
 */

// Archived matches come after the active ones, so a shorter page is enough.
const ACTIVE_LIMIT = 20;
const ARCHIVED_LIMIT = 10;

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
  results: readonly ChatListItem[];
  recent: readonly ChatListItem[];
  loading: boolean;
  onSelect: (id: string) => void;
  onNewChat: () => void;
}) {
  const items = query.trim() ? results : recent.slice(0, 8);
  return (
    <CommandList>
      {query.trim() && !loading ? (
        <CommandEmpty>No chats match “{query.trim()}”.</CommandEmpty>
      ) : null}
      {!query.trim() ? (
        <CommandGroup heading="Actions">
          <CommandItem value="new-chat" onSelect={onNewChat}>
            <SquarePenIcon />
            New chat
          </CommandItem>
        </CommandGroup>
      ) : null}
      {items.length > 0 ? (
        <CommandGroup heading={query.trim() ? "Chats" : "Recent"}>
          {items.map((item) => (
            <CommandItem
              key={item.id}
              value={item.id}
              keywords={[item.title ?? UNTITLED]}
              onSelect={() => onSelect(item.id)}
            >
              <ChatIcon item={item} />
              <span className="min-w-0 flex-1 truncate">
                {item.title ?? UNTITLED}
              </span>
              {item.archived ? (
                <CommandShortcut>
                  <Badge variant="soft" color="default" size="sm">
                    Archived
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

function useSearch(query: string, open: boolean) {
  const [results, setResults] = useState<ChatListItem[]>([]);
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
      const page = (archived: boolean) => {
        const params = new URLSearchParams({
          query: term,
          limit: String(archived ? ARCHIVED_LIMIT : ACTIVE_LIMIT),
        });
        if (archived) {
          params.set("archived", "1");
        }
        return fetch(`/api/chats?${params}`, { signal: controller.signal })
          .then((response) => (response.ok ? response.json() : { items: [] }))
          .then((body: { items: Parameters<typeof toListItem>[0][] }) =>
            body.items.map(toListItem),
          );
      };
      Promise.all([page(false), page(true)])
        .then(([active, archived]) => {
          setResults([...active, ...archived]);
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
  onSelect: (id: string) => void;
  onNewChat: () => void;
}) {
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
      title="Search chats"
      description="Find a conversation by its title, archived ones included."
    >
      <Command shouldFilter={false} loop>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          placeholder="Search chats…"
          aria-label="Search chats"
        />
        <SearchResults
          query={query}
          results={results}
          recent={recent}
          loading={loading}
          onSelect={(id) => {
            onOpenChange(false);
            setQuery("");
            onSelect(id);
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
