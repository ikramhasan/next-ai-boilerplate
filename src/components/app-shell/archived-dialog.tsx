"use client";

import { ArchiveIcon, ArchiveRestoreIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { ChatListItem } from "@/lib/chat-ui/list-store";
import { UNTITLED } from "./conversation-list";

/*
 * Archived chats: out of the sidebar, never deleted. Open one, bring it
 * back, or delete it.
 */

const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function ArchivedList({
  items,
  loading,
  onOpen,
  onUnarchive,
  onDelete,
  hasMore,
  onLoadMore,
}: {
  items: readonly ChatListItem[];
  loading: boolean;
  onOpen: () => void;
  onUnarchive: (id: string) => void;
  onDelete: (id: string) => void;
  hasMore: boolean;
  onLoadMore: () => void;
}) {
  if (loading && items.length === 0) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-12 rounded-xl" />
        <Skeleton className="h-12 rounded-xl" />
        <Skeleton className="h-12 rounded-xl" />
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <Empty size="sm">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ArchiveIcon />
          </EmptyMedia>
          <EmptyTitle>No archived chats</EmptyTitle>
          <EmptyDescription>
            Archive a chat from its menu to tidy the sidebar without deleting
            it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul className="flex flex-col">
      {items.map((item) => (
        <li
          key={item.id}
          data-chat-id={item.id}
          className="flex min-h-12 items-center gap-2 border-b border-separator/60 last:border-b-0"
        >
          <Link
            href={`/chat/${item.id}`}
            onNavigate={onOpen}
            className="flex min-w-0 flex-1 flex-col rounded-lg px-1 py-1.5 outline-none focus-visible:focus-ring"
          >
            <span className="truncate text-sm font-medium text-foreground">
              {item.title ?? UNTITLED}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {dateFormat.format(new Date(item.lastMessageAt))}
            </span>
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Unarchive ${item.title ?? UNTITLED}`}
            onClick={() => onUnarchive(item.id)}
          >
            <ArchiveRestoreIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${item.title ?? UNTITLED}`}
            onClick={() => onDelete(item.id)}
            className="hover:text-danger"
          >
            <Trash2Icon />
          </Button>
        </li>
      ))}
      {hasMore ? (
        <li className="flex justify-center pt-2">
          <Button variant="ghost" size="sm" onClick={onLoadMore}>
            Show more
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

export function ArchivedDialog({
  open,
  onOpenChange,
  onUnarchive,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnarchive: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const app = useChatApp();
  const snapshot = useSyncExternalStore(
    app.archived.subscribe,
    app.archived.getSnapshot,
    app.archived.getSnapshot,
  );
  const [loading, setLoading] = useState(false);
  const load = useEffectEvent(() => {
    setLoading(true);
    app
      .refreshArchived()
      .catch(() => undefined)
      .finally(() => setLoading(false));
  });
  useEffect(() => {
    if (open) {
      load();
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Archived chats</DialogTitle>
          <DialogDescription>
            Out of the sidebar until you bring them back.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ArchivedList
            items={snapshot.items}
            loading={loading || !snapshot.ready}
            onOpen={() => onOpenChange(false)}
            onUnarchive={onUnarchive}
            onDelete={onDelete}
            hasMore={snapshot.nextCursor !== null}
            onLoadMore={() => {
              app.loadMoreArchived().catch(() => undefined);
            }}
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
