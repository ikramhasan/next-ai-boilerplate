"use client";

import { useTranslations } from "next-intl";
import type { SharedWithMeItem } from "@/lib/sharing/types";
import { SharedDay } from "./shared-chat-date";
import { SharedRowLink } from "./shared-list";

/*
 * "Shared with me": the chats other people shared with the signed-in user's
 * address, newest first, each a link to its shared page. A dot marks one
 * not opened yet.
 */

export function SharedWithMeList({
  items,
}: {
  items: readonly SharedWithMeItem[];
}) {
  const t = useTranslations("sharing.withMe");
  if (items.length === 0) {
    return <p className="py-6 text-sm text-muted-foreground">{t("empty")}</p>;
  }
  return (
    <ul data-slot="shared-with-me" className="-mx-2 flex flex-col">
      {items.map((item) => (
        <li
          key={item.shareId}
          className="flex border-b border-separator/60 last:border-b-0"
        >
          <SharedRowLink
            href={`/share/${item.shareId}`}
            title={item.title}
            trailing={
              item.isNew ? (
                <span
                  data-slot="shared-new"
                  className="size-2 shrink-0 rounded-full bg-primary"
                >
                  <span className="sr-only">{t("new")}</span>
                </span>
              ) : null
            }
          >
            <span className="truncate">{item.sharedByName}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0 tabular-nums">
              <SharedDay iso={item.sharedAt} />
            </span>
          </SharedRowLink>
        </li>
      ))}
    </ul>
  );
}
