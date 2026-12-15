"use client";

import { cn } from "cn";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "@/components/ui/pagination";
import { intlLocale } from "@/i18n/config";
import { type AppHref, Link } from "@/i18n/navigation";

/*
 * The catalogue's pages: Previous, the first and last page, two around the
 * current one, and ellipses between. Every entry is a real `next/link`
 * (prefetched, opens in a new tab, works without JavaScript); a plain
 * click is handed to `onPage`, which navigates in a transition so the
 * current cards stay until the next ones arrive. On phones only the first,
 * current and last pages show.
 */

/** The page numbers to show: first, last, and one either side of the current. */
function pageWindow(page: number, pageCount: number): (number | "gap")[] {
  const pages = new Set([1, pageCount, page - 1, page, page + 1]);
  const sorted = [...pages]
    .filter((entry) => entry >= 1 && entry <= pageCount)
    .sort((a, b) => a - b);
  const result: (number | "gap")[] = [];
  for (const entry of sorted) {
    const previous = result.at(-1);
    if (typeof previous === "number" && entry - previous > 1) {
      result.push(entry - previous === 2 ? previous + 1 : "gap");
    }
    result.push(entry);
  }
  return result;
}

function PageLink({
  href,
  onClick,
  active = false,
  disabled = false,
  label,
  className,
  children,
}: {
  href: AppHref;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  if (disabled) {
    return (
      <Button
        variant="ghost"
        size="sm"
        disabled
        aria-label={label}
        className={className}
      >
        {children}
      </Button>
    );
  }
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onNavigate={(event) => {
        event.preventDefault();
        onClick();
      }}
      className={cn(
        buttonVariants({ variant: active ? "tertiary" : "ghost", size: "sm" }),
        "hover:bg-default-hover",
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function ConnectionsPagination({
  page,
  pageCount,
  hrefFor,
  onPage,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => AppHref;
  onPage: (page: number) => void;
}) {
  const t = useTranslations("connections.pagination");
  const numberFormat = new Intl.NumberFormat(intlLocale(useLocale()));
  return (
    <Pagination aria-label={t("label")} className="pt-2">
      <PaginationContent className="self-center">
        <PaginationItem>
          <PageLink
            href={hrefFor(page - 1)}
            onClick={() => onPage(page - 1)}
            disabled={page <= 1}
            label={t("previousLabel")}
            className="gap-1 px-2.5"
          >
            <ChevronLeftIcon aria-hidden className="size-4 rtl:rotate-180" />
            <span className="max-sm:sr-only">{t("previous")}</span>
          </PageLink>
        </PaginationItem>
        {pageWindow(page, pageCount).map((entry, index) =>
          entry === "gap" ? (
            <PaginationItem
              // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no identity.
              key={`gap-${index}`}
            >
              <PaginationEllipsis className="max-sm:w-5" />
            </PaginationItem>
          ) : (
            <PaginationItem
              key={entry}
              className={cn(
                entry !== page &&
                  entry !== 1 &&
                  entry !== pageCount &&
                  "max-sm:hidden",
              )}
            >
              <PageLink
                href={hrefFor(entry)}
                onClick={() => onPage(entry)}
                active={entry === page}
                label={t("page", { page: numberFormat.format(entry) })}
                className="min-w-9 px-2 tabular-nums md:min-w-8"
              >
                {numberFormat.format(entry)}
              </PageLink>
            </PaginationItem>
          ),
        )}
        <PaginationItem>
          <PageLink
            href={hrefFor(page + 1)}
            onClick={() => onPage(page + 1)}
            disabled={page >= pageCount}
            label={t("nextLabel")}
            className="gap-1 px-2.5"
          >
            <span className="max-sm:sr-only">{t("next")}</span>
            <ChevronRightIcon aria-hidden className="size-4 rtl:rotate-180" />
          </PageLink>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
