import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { Skeleton } from "@/components/ui/skeleton";

/*
 * The `/connections` page's frame (header bar, title, intro) and the
 * catalogue's loading state: shapes the size of the real search, switch,
 * count and cards, so nothing moves when the list arrives.
 */

export function ConnectionsPageFrame({ children }: { children: ReactNode }) {
  const t = useTranslations("connections.page");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-balance font-semibold text-2xl tracking-tight">
            {t("title")}
          </h1>
          <p className="max-w-2xl text-pretty text-muted-foreground text-sm">
            {t("intro")}
          </p>
        </div>
        {children}
      </div>
    </div>
  );
}

const CARD_KEYS = Array.from({ length: 12 }, (_, index) => `card-${index}`);

export function ConnectionsSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-hidden="true">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Skeleton className="h-9 w-full rounded-(--field-radius) sm:max-w-80" />
        <Skeleton className="h-11 w-full rounded-2xl sm:w-48 md:h-10" />
      </div>
      <div className="flex flex-col gap-4">
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-36" />
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {CARD_KEYS.map((key) => (
            <ConnectionCardSkeleton key={key} />
          ))}
        </ul>
      </div>
    </div>
  );
}

function ConnectionCardSkeleton() {
  return (
    <li className="flex flex-col gap-3 rounded-3xl bg-surface p-4 shadow-surface">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 shrink-0 rounded-xl" />
        <Skeleton className="h-4 w-32" />
      </div>
      <div className="flex min-h-[calc(3lh+1.25rem)] flex-col gap-2 pt-1 text-sm">
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-11/12" />
        <Skeleton className="h-3 w-2/3" />
      </div>
      <div className="mt-auto flex min-h-9 items-center justify-end md:min-h-8">
        <Skeleton className="h-9 w-24 rounded-3xl md:h-8" />
      </div>
    </li>
  );
}
