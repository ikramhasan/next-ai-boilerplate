"use client";

import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import type { SharedWithMeItem } from "@/lib/sharing/types";
import { SharedDay } from "./shared-chat-date";

/*
 * The "Shared with me" page's list: the chats other people shared with the
 * signed-in user's address, newest first, each a link to its shared page.
 * A dot marks one not opened yet.
 */

export function SharedWithMeList({
  items,
}: {
  items: readonly SharedWithMeItem[];
}) {
  const t = useTranslations("sharing");
  if (items.length === 0) {
    return (
      <p className="py-6 text-sm text-muted-foreground">{t("withMe.empty")}</p>
    );
  }
  return (
    <ul data-slot="shared-with-me" className="-mx-2 flex flex-col">
      {items.map((item) => (
        <li
          key={item.shareId}
          className="border-b border-separator/60 last:border-b-0"
        >
          <Link
            href={`/share/${item.shareId}`}
            className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 outline-none [transition:background-color_100ms_var(--ease-out)] hover:bg-default/60 focus-visible:focus-ring"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span
                data-untitled={item.title === null || undefined}
                className="truncate text-sm font-medium text-foreground data-untitled:text-muted-foreground"
              >
                {item.title ?? t("untitled")}
              </span>
              <span className="flex min-w-0 gap-1 text-xs text-muted-foreground">
                <span className="truncate">{item.sharedByName}</span>
                <span aria-hidden="true">·</span>
                <span className="shrink-0 tabular-nums">
                  <SharedDay iso={item.sharedAt} />
                </span>
              </span>
            </span>
            {item.isNew ? (
              <span
                data-slot="shared-new"
                className="size-2 shrink-0 rounded-full bg-primary"
              >
                <span className="sr-only">{t("withMe.new")}</span>
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

const SKELETON_WIDTHS = [60, 44, 52];

/** Rows the size of the real ones, while the list loads. */
export function SharedWithMeSkeleton() {
  return (
    <div className="flex flex-col" aria-busy="true" aria-hidden="true">
      {SKELETON_WIDTHS.map((width) => (
        <div
          key={width}
          className="flex min-h-14 flex-col justify-center gap-1.5 border-b border-separator/60 py-2 last:border-b-0"
        >
          <Skeleton className="h-3.5" style={{ width: `${width}%` }} />
          <Skeleton className="h-3 w-40" />
        </div>
      ))}
    </div>
  );
}
