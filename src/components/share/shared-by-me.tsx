"use client";

import { cn } from "cn";
import {
  BanIcon,
  CheckIcon,
  CopyIcon,
  GlobeIcon,
  Link2OffIcon,
  LockIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useChatApp } from "@/components/chat/chat-app-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { type AppHref, Link } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import { stopSharingAction } from "@/lib/sharing/actions";
import type { SharedByMeItem } from "@/lib/sharing/types";
import { CopyLinkFallback } from "./copy-link-fallback";
import { SharedDay } from "./shared-chat-date";
import { SharedRowLink } from "./shared-list";
import { StopSharingDialog } from "./stop-sharing-dialog";
import { useCopyLink } from "./use-copy-link";

/*
 * "Shared by me": the user's own links, newest first. An icon and words tell
 * a public link from one for invited people; each opens the shared page,
 * and can be copied or stopped here. A link an admin took down stays listed
 * and opens the chat itself: its page is gone, for the owner too.
 *
 * It never says whether anybody opened a chat.
 */

function accessOf(item: SharedByMeItem): "removed" | "public" | "restricted" {
  if (item.removed) {
    return "removed";
  }
  return item.isPublic ? "public" : "restricted";
}

/** Who can open it: "Anyone with the link · 2 people", "3 people". */
function Access({
  item,
  publicLinks,
}: {
  item: SharedByMeItem;
  publicLinks: boolean;
}) {
  const t = useTranslations("sharing");
  if (item.removed) {
    return (
      <>
        <BanIcon aria-hidden="true" className="size-3 shrink-0 text-danger" />
        <span className="truncate text-danger-soft-foreground">
          {t("byMe.removed")}
        </span>
      </>
    );
  }
  const people = t("byMe.people", { count: item.people });
  if (!item.isPublic) {
    return (
      <>
        <LockIcon aria-hidden="true" className="size-3 shrink-0" />
        <span className="truncate">{people}</span>
      </>
    );
  }
  return (
    <>
      <GlobeIcon aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">
        {publicLinks ? t("access.public") : t("access.publicOff")}
        {item.people > 0 ? ` · ${people}` : null}
      </span>
    </>
  );
}

function Row({
  item,
  publicLinks,
  stopping,
  onStop,
}: {
  item: SharedByMeItem;
  publicLinks: boolean;
  stopping: boolean;
  onStop: () => void;
}) {
  const t = useTranslations("sharing");
  const link = useCopyLink(item.url);
  const title = item.title ?? t("untitled");
  return (
    <li
      data-share={item.shareId}
      data-access={accessOf(item)}
      className="border-b border-separator/60 last:border-b-0"
    >
      <div className="flex items-center gap-1">
        <SharedRowLink
          href={
            item.removed ? `/chat/${item.chatId}` : `/share/${item.shareId}`
          }
          title={item.title}
        >
          <Access item={item} publicLinks={publicLinks} />
          <span aria-hidden="true">·</span>
          <span className="shrink-0 tabular-nums">
            <SharedDay iso={item.sharedAt} />
          </span>
        </SharedRowLink>
        {item.removed ? null : (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("byMe.copy", { title })}
              onClick={link.copy}
              className="shrink-0 text-muted-foreground"
            >
              {link.copied ? <CheckIcon /> : <CopyIcon />}
            </Button>
            <span role="status" className="sr-only">
              {link.copied ? t("link.copied") : null}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("byMe.stop", { title })}
              disabled={stopping}
              onClick={onStop}
              className="shrink-0 text-muted-foreground hover:text-danger"
            >
              {stopping ? <Spinner size="sm" /> : <Link2OffIcon />}
            </Button>
          </>
        )}
      </div>
      {link.failed ? (
        <div className="px-2 pb-3">
          <CopyLinkFallback url={item.url} />
        </div>
      ) : null}
    </li>
  );
}

export function SharedByMeList({
  items,
  publicLinks,
  moreHref,
  stopping,
  onStop,
}: {
  items: readonly SharedByMeItem[];
  /** "Anyone with the link" works right now. */
  publicLinks: boolean;
  /** Where "Show more" leads, when there is more. */
  moreHref?: AppHref;
  /** Chats being stopped. */
  stopping: ReadonlySet<string>;
  onStop: (item: SharedByMeItem) => void;
}) {
  const t = useTranslations("sharing.byMe");
  const [asking, setAsking] = useState(false);
  const [target, setTarget] = useState<SharedByMeItem | null>(null);
  if (items.length === 0) {
    return <p className="py-6 text-sm text-muted-foreground">{t("empty")}</p>;
  }
  return (
    <>
      <ul data-slot="shared-by-me" className="-mx-2 flex flex-col">
        {items.map((item) => (
          <Row
            key={item.shareId}
            item={item}
            publicLinks={publicLinks}
            stopping={stopping.has(item.chatId)}
            onStop={() => {
              setTarget(item);
              setAsking(true);
            }}
          />
        ))}
      </ul>
      {moreHref ? (
        <Link
          href={moreHref}
          scroll={false}
          prefetch={false}
          className={cn(
            buttonVariants({ variant: "tertiary", size: "sm" }),
            "self-center",
          )}
        >
          {t("more")}
        </Link>
      ) : null}
      <StopSharingDialog
        open={asking}
        onOpenChange={setAsking}
        onConfirm={() => target && onStop(target)}
      />
    </>
  );
}

/** The list wired to the server. */
export function SharedByMeContainer({
  items,
  ...props
}: Pick<
  Parameters<typeof SharedByMeList>[0],
  "items" | "publicLinks" | "moreHref"
>) {
  const t = useTranslations("sharing.outcomes");
  const { sync } = useChatApp();
  const router = useAppRouter();
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  // Gone from the list at once; the refresh brings the server's.
  const [stopped, setStopped] = useState<ReadonlySet<string>>(new Set());

  async function stop({ chatId, shareId }: SharedByMeItem) {
    setStopping((current) => new Set(current).add(chatId));
    const result = await stopSharingAction({ chatId }).catch(() => null);
    setStopping((current) => {
      const next = new Set(current);
      next.delete(chatId);
      return next;
    });
    if (result?.ok) {
      setStopped((current) => new Set(current).add(shareId));
      sync.overlay(chatId, { sharing: null }, "listed", 10_000);
      void sync.requestPull("share-changed");
    } else {
      toast.add({ title: result?.error ?? t("stopFailed"), type: "error" });
    }
    // Refused too: an admin may have taken it down meanwhile.
    router.refresh();
  }

  return (
    <SharedByMeList
      {...props}
      items={items.filter((item) => !stopped.has(item.shareId))}
      stopping={stopping}
      onStop={stop}
    />
  );
}
