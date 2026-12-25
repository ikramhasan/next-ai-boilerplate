import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { type AppHref, Link } from "@/i18n/navigation";

/*
 * What both "Shared chats" lists are made of: rows that link to a chat by
 * its title, with one line under it, and their skeleton.
 */

/** The chat's title over `children`, all of it the link. */
export function SharedRowLink({
  href,
  title,
  trailing,
  children,
}: {
  href: AppHref;
  /** Null for an untitled chat. */
  title: string | null;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("sharing");
  return (
    <Link
      href={href}
      // A list of them would each fetch the chat's styles ahead, unused.
      prefetch={false}
      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 outline-none [transition:background-color_100ms_var(--ease-out)] hover:bg-default/60 focus-visible:focus-ring"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          data-untitled={title === null || undefined}
          className="truncate text-sm font-medium text-foreground data-untitled:text-muted-foreground"
        >
          {title ?? t("untitled")}
        </span>
        <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {children}
        </span>
      </span>
      {trailing}
    </Link>
  );
}

const SKELETON_WIDTHS = [60, 44, 52];

/** Rows the size of the real ones, while the list loads. */
export function SharedListSkeleton() {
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
