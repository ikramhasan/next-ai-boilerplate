"use client";

import { ArchiveIcon, ArchiveRestoreIcon, Trash2Icon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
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
import { intlLocale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import type { ChatListItem } from "@/lib/chat-ui/list-store";
import { useChatTitle } from "./conversation-list";

/*
 * Archived chats: out of the sidebar, never deleted. Open one, bring it
 * back, or delete it.
 */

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
  const t = useTranslations("shell.archived");
  const chatTitle = useChatTitle();
  const dateFormat = new Intl.DateTimeFormat(intlLocale(useLocale()), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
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
          <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("emptyDescription")}</EmptyDescription>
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
              {chatTitle(item.title)}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {dateFormat.format(new Date(item.lastMessageAt))}
            </span>
          </Link>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("unarchive", { title: chatTitle(item.title) })}
            onClick={() => onUnarchive(item.id)}
          >
            <ArchiveRestoreIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("delete", { title: chatTitle(item.title) })}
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
            {t("showMore")}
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
  const t = useTranslations("shell.archived");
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
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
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
