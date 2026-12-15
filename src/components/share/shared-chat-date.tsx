"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useSyncExternalStore } from "react";
import { intlLocale, type Locale } from "@/i18n/config";
import type { SharedChat } from "@/lib/sharing/types";

/*
 * A shared chat's byline: who shared it (for an invited viewer and the
 * owner) and the day the snapshot was taken ("15 Dec 2026"), in the page's
 * language and the reader's own time zone. The server does not know that
 * zone: it renders the UTC day, and the browser swaps in its own right
 * after hydration (React's server snapshot, so there is no mismatch).
 */

const OPTIONS: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
};

function format(iso: string, locale: Locale, timeZone?: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat(intlLocale(locale), {
        ...OPTIONS,
        timeZone,
      }).format(date);
}

const subscribe = () => () => undefined;

function useSnapshotDay(iso: string): string {
  const locale = useLocale();
  return useSyncExternalStore(
    subscribe,
    () => format(iso, locale),
    () => format(iso, locale, "UTC"),
  );
}

/** A day ("15 Dec 2026") in the page's language and the reader's zone. */
export function SharedDay({ iso }: { iso: string }) {
  return <time dateTime={iso}>{useSnapshotDay(iso)}</time>;
}

/** "Shared by Ada on 15 Dec 2026", "Shared by you on …", "Shared 15 Dec 2026". */
export function SharedChatByline({
  chat,
}: {
  chat: Pick<SharedChat, "access" | "sharedByName" | "snapshotAt">;
}) {
  const t = useTranslations("sharing.page");
  const date = useSnapshotDay(chat.snapshotAt);
  const tags = {
    date,
    time: (chunks: ReactNode) => (
      <time dateTime={chat.snapshotAt} className="tabular-nums">
        {chunks}
      </time>
    ),
  };
  if (chat.access === "owner") {
    return <>{t.rich("bylineOwner", tags)}</>;
  }
  if (!chat.sharedByName) {
    return <>{t.rich("bylinePublic", tags)}</>;
  }
  return (
    <>
      {t.rich("byline", {
        ...tags,
        name: chat.sharedByName,
        person: (chunks: ReactNode) => (
          <span className="font-medium wrap-anywhere text-foreground">
            {chunks}
          </span>
        ),
      })}
    </>
  );
}
