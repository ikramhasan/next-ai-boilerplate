"use client";

import { cn } from "cn";
import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationSummary,
} from "@/components/ui/pagination";
import { useAdminFormat } from "./use-admin-format";
import { useAdminUrl } from "./use-admin-url";

/*
 * Pages of a server-paginated admin list. Every page is a real link (open
 * in a new tab, copy, no JavaScript needed); a plain click is handed to
 * `onPage` so the list can navigate inside a transition and keep its rows
 * on screen while the next page loads.
 */

/** The page numbers to show: first, last, and two around the current. */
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

/** `admin.pagination.range`'s `noun`. */
export type AdminPaginationNoun =
  | "results"
  | "users"
  | "entries"
  | "runs"
  | "events"
  | "chats"
  | "ratings"
  | "reports";

function plainClick(event: MouseEvent) {
  return !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export function AdminPagination({
  page,
  pageCount,
  pageSize,
  total,
  noun = "results",
  hrefFor,
  onPage,
  pageSizes,
  onPageSize,
  className,
}: {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  /** What the list counts, for the summary ("1–25 of 300 users"). */
  noun?: AdminPaginationNoun;
  hrefFor: (page: number) => string;
  onPage: (page: number) => void;
  /** Offer a page size menu (omit for fixed-size lists). */
  pageSizes?: readonly number[];
  onPageSize?: (size: number) => void;
  className?: string;
}) {
  const t = useTranslations("admin.pagination");
  const format = useAdminFormat();
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(total, page * pageSize);
  const link = (target: number) => ({
    href: hrefFor(target),
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      if (plainClick(event)) {
        event.preventDefault();
        onPage(target);
      }
    },
  });
  return (
    <Pagination
      aria-label={t("label")}
      size="sm"
      className={cn("gap-3 sm:gap-4", className)}
    >
      <PaginationSummary className="flex-wrap tabular-nums">
        <span>
          {first > last
            ? t("pageOf", {
                page: format.count(page),
                pageCount: format.count(pageCount),
              })
            : t("range", {
                first: format.count(first),
                last: format.count(last),
                total,
                noun,
              })}
        </span>
        {pageSizes && onPageSize ? (
          <span className="flex items-center gap-2">
            <span aria-hidden className="max-sm:hidden">
              {t("rows")}
            </span>
            <NativeSelect
              size="sm"
              aria-label={t("rowsPerPage")}
              value={String(pageSize)}
              onChange={(event) => onPageSize(Number(event.target.value))}
              className="w-[4.5rem] [&>select]:text-base sm:[&>select]:text-sm"
            >
              {pageSizes.map((size) => (
                <NativeSelectOption key={size} value={String(size)}>
                  {format.count(size)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </span>
        ) : null}
      </PaginationSummary>
      {pageCount > 1 ? (
        <PaginationContent>
          <PaginationItem>
            {page > 1 ? (
              <PaginationPrevious {...link(page - 1)} text={t("prev")} />
            ) : (
              <PaginationPrevious
                text={t("prev")}
                aria-disabled="true"
                className="pointer-events-none opacity-50"
              />
            )}
          </PaginationItem>
          {pageWindow(page, pageCount).map((entry, index) =>
            entry === "gap" ? (
              <PaginationItem
                // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no identity.
                key={`gap-${index}`}
                className="max-sm:hidden"
              >
                <PaginationEllipsis />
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
                <PaginationLink
                  {...link(entry)}
                  isActive={entry === page}
                  aria-label={t("page", { page: format.count(entry) })}
                  className="w-auto min-w-8 px-1.5 tabular-nums md:min-w-7"
                >
                  {format.count(entry)}
                </PaginationLink>
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            {page < pageCount ? (
              <PaginationNext {...link(page + 1)} text={t("next")} />
            ) : (
              <PaginationNext
                text={t("next")}
                aria-disabled="true"
                className="pointer-events-none opacity-50"
              />
            )}
          </PaginationItem>
        </PaginationContent>
      ) : null}
    </Pagination>
  );
}

/**
 * Paging kept in one query parameter (`?runs=3`) next to the page's other
 * state, for fixed-size lists on a page with several of them.
 */
export function AdminQueryPagination({
  param,
  page,
  pageCount,
  pageSize,
  total,
  noun,
}: {
  param: string;
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  noun: AdminPaginationNoun;
}) {
  const { hrefWith, navigate, pending } = useAdminUrl([param]);
  const params = (target: number) =>
    new URLSearchParams(target === 1 ? {} : { [param]: String(target) });
  return (
    <div
      aria-busy={pending || undefined}
      className="transition-opacity duration-200 data-pending:opacity-60"
      data-pending={pending || undefined}
    >
      <AdminPagination
        page={page}
        pageCount={pageCount}
        pageSize={pageSize}
        total={total}
        noun={noun}
        hrefFor={(target) => hrefWith(params(target))}
        onPage={(target) => navigate(params(target))}
      />
    </div>
  );
}
