"use client";

import { cn } from "cn";
import {
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  SearchXIcon,
  UsersIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useOptimistic } from "react";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount } from "@/components/usage/usage-format";
import {
  type AdminUserFilters,
  type AdminUserSort,
  type AdminUserSortDefault,
  adminUserFiltersSchema,
  adminUserFiltersToParams,
  DEFAULT_USER_SORT,
} from "@/lib/admin/filters";
import type { AdminUserRow } from "@/lib/admin/users";
import { DAILY_SPEND_CAP_NANO_USD } from "@/lib/ai/limits";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatDate, formatDateTime, formatRelative } from "./admin-format";
import { AdminPagination } from "./admin-pagination";
import {
  AdminPeriodToggle,
  AdminUserFilterChips,
  AdminUserFilterSheet,
  AdminUserSearch,
  activeFilterCount,
  clearedFilters,
  SPEND_PERIOD_LABELS,
} from "./admin-user-filters";
import { AdminUserBadges, AdminUserIdentity } from "./admin-user-identity";
import { useAdminUrl } from "./use-admin-url";

/*
 * The users list, on the users page (accounts) and the usage page (usage
 * columns): one component, two column sets. Filtering, sorting and paging
 * happen on the server and live in the URL; the table is controlled
 * (`filters` in, `onChange` out) and `AdminUsersTableContainer` wires it
 * to the URL. While the next page loads the current rows stay, dimmed,
 * and the controls already show the new state (optimistic).
 *
 * Phones: the table scrolls sideways with the person pinned on the left.
 * Every row links to the account; the name is the link (keyboard, middle
 * click), a click anywhere else on the row goes there too.
 */

export type AdminUsersColumns = "accounts" | "usage";

export interface AdminUserListData {
  rows: readonly AdminUserRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const PAGE_SIZES = [10, 25, 50, 100] as const;

const ADMIN_USER_FILTER_KEYS = Object.keys(adminUserFiltersSchema.shape);

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

function sortState(sort: AdminUserSort, filters: AdminUserFilters) {
  const active = filters.sort === sort;
  const ascending = filters.dir === "asc";
  if (!active) {
    // Numbers and dates start biggest/newest first; names start A to Z.
    const first: "asc" | "desc" =
      sort === "name" || sort === "email" ? "asc" : "desc";
    return {
      active,
      next: first,
      Icon: ArrowUpDownIcon,
      ariaSort: "none" as const,
    };
  }
  return {
    active,
    next: ascending ? ("desc" as const) : ("asc" as const),
    Icon: ascending ? ArrowUpIcon : ArrowDownIcon,
    ariaSort: ascending ? ("ascending" as const) : ("descending" as const),
  };
}

function meterClass(share: number) {
  if (share >= 1) {
    return "bg-danger";
  }
  return share >= 0.8 ? "bg-warning" : "bg-primary";
}

function SortHeader({
  label,
  sort,
  filters,
  onSort,
  className,
  numeric = false,
}: {
  label: string;
  sort: AdminUserSort;
  filters: AdminUserFilters;
  onSort: (sort: AdminUserSort, dir: "asc" | "desc") => void;
  className?: string;
  numeric?: boolean;
}) {
  const { active, next, Icon, ariaSort } = sortState(sort, filters);
  return (
    <TableHead
      aria-sort={ariaSort}
      className={cn(numeric && "text-end", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sort, next)}
        className={cn(
          "group/sort -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring",
          numeric && "flex-row-reverse",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon
          aria-hidden
          className={cn(
            "size-3.5 shrink-0",
            !active &&
              "opacity-0 transition-opacity duration-150 group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60",
          )}
        />
        <span className="sr-only">
          {active
            ? `, sorted ${filters.dir === "asc" ? "ascending" : "descending"}`
            : ""}
        </span>
      </button>
    </TableHead>
  );
}

function When({ value, now }: { value: Date | string | null; now: number }) {
  if (!value) {
    return <span className="text-muted-foreground">Never</span>;
  }
  return (
    <time
      dateTime={new Date(value).toISOString()}
      title={formatDateTime(value)}
    >
      {formatRelative(value, now)}
    </time>
  );
}

function TodayCell({ row }: { row: AdminUserRow }) {
  const cap = row.customCapNanoUsd ?? DAILY_SPEND_CAP_NANO_USD;
  const share = cap > 0 ? row.spendTodayNanoUsd / cap : 1;
  return (
    <span className="flex flex-col items-end gap-1">
      <span>
        {formatCost(row.spendTodayNanoUsd)}
        <span className="text-muted-foreground">
          {" "}
          / {formatCost(cap)}
          {row.customCapNanoUsd !== null ? "*" : ""}
        </span>
      </span>
      <span
        aria-hidden
        className="h-1 w-16 overflow-hidden rounded-full bg-default"
      >
        <span
          className={cn("block h-full rounded-full", meterClass(share))}
          style={{ width: `${Math.min(100, share * 100)}%` }}
        />
      </span>
    </span>
  );
}

export function AdminUsersTable({
  list,
  filters,
  columns,
  now,
  pending = false,
  onChange,
  hrefFor,
  emptyHint,
}: {
  list: AdminUserListData;
  filters: AdminUserFilters;
  columns: AdminUsersColumns;
  /** The server's render time (relative times match on both sides). */
  now: number;
  pending?: boolean;
  onChange: (next: AdminUserFilters, options?: { replace?: boolean }) => void;
  /** The URL of these filters (pagination links). */
  hrefFor: (filters: AdminUserFilters) => string;
  /** Under the "no users yet" title. */
  emptyHint?: string;
}) {
  const router = useRouter();
  const narrowed = activeFilterCount(filters) > 0 || filters.q !== undefined;
  const period = SPEND_PERIOD_LABELS[filters.period];
  const sort = (next: AdminUserSort, dir: "asc" | "desc") =>
    onChange({ ...filters, sort: next, dir, page: 1 });
  const openRow = (event: MouseEvent<HTMLTableRowElement>, id: string) => {
    const target = event.target as HTMLElement;
    if (
      target.closest("a,button,input,label") ||
      window.getSelection()?.toString()
    ) {
      return;
    }
    const href = `/admin/users/${id}` as Route;
    if (event.metaKey || event.ctrlKey) {
      window.open(href, "_blank", "noopener");
      return;
    }
    router.push(href);
  };

  const header = (
    <TableHeader>
      <TableRow>
        <SortHeader
          label="User"
          sort="name"
          filters={filters}
          onSort={sort}
          className="sticky start-0 z-10 w-44 min-w-44 bg-surface-secondary sm:w-auto sm:min-w-56"
        />
        {columns === "accounts" ? (
          <>
            <TableHead>Status</TableHead>
            <SortHeader
              label="Joined"
              sort="joined"
              filters={filters}
              onSort={sort}
            />
            <SortHeader
              label="Last active"
              sort="lastActive"
              filters={filters}
              onSort={sort}
            />
            <SortHeader
              label={`Spend · ${period}`}
              sort="spend"
              filters={filters}
              onSort={sort}
              numeric
            />
          </>
        ) : (
          <>
            <SortHeader
              label={`Turns · ${period}`}
              sort="turns"
              filters={filters}
              onSort={sort}
              numeric
            />
            <SortHeader
              label="Tokens"
              sort="tokens"
              filters={filters}
              onSort={sort}
              numeric
            />
            <SortHeader
              label={`Spend · ${period}`}
              sort="spend"
              filters={filters}
              onSort={sort}
              numeric
            />
            <TableHead className="text-end">Today / cap</TableHead>
            <SortHeader
              label="Last active"
              sort="lastActive"
              filters={filters}
              onSort={sort}
            />
          </>
        )}
      </TableRow>
    </TableHeader>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="admin-users-table">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AdminUserSearch
            filters={filters}
            onChange={onChange}
            className="sm:me-auto"
          />
          <AdminPeriodToggle filters={filters} onChange={onChange} />
          <AdminUserFilterSheet
            filters={filters}
            onChange={onChange}
            total={list.total}
            pending={pending}
          />
        </div>
        <AdminUserFilterChips filters={filters} onChange={onChange} />
      </div>
      <p
        className="flex min-h-5 items-center gap-2 text-muted-foreground text-sm tabular-nums"
        aria-live="polite"
        data-testid="admin-users-count"
      >
        <span>
          {formatCount(list.total)} {list.total === 1 ? "user" : "users"}
          {narrowed ? " match" : ""}
        </span>
        {pending ? (
          <>
            <Spinner size="sm" />
            <span className="sr-only">Updating</span>
          </>
        ) : null}
      </p>
      <div
        aria-busy={pending || undefined}
        data-pending={pending || undefined}
        className="transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
      >
        {list.rows.length === 0 ? (
          <NoRows
            list={list}
            narrowed={narrowed}
            emptyHint={emptyHint}
            onClear={() =>
              onChange({ ...clearedFilters(filters), q: undefined })
            }
            onFirstPage={() => onChange({ ...filters, page: 1 })}
          />
        ) : (
          <Table aria-label="Users" aria-rowcount={list.total + 1}>
            {header}
            <TableBody>
              {list.rows.map((row, index) => (
                <TableRow
                  key={row.id}
                  aria-rowindex={(list.page - 1) * list.pageSize + index + 2}
                  onClick={(event) => openRow(event, row.id)}
                  className="group/row cursor-pointer"
                >
                  <TableCell className="sticky start-0 z-10 max-w-44 py-2.5 sm:max-w-72 group-hover/row:bg-[color-mix(in_oklab,var(--surface),var(--surface-secondary)_40%)]">
                    <Link
                      href={`/admin/users/${row.id}` as Route}
                      // Account pages are heavy and per request: open on click.
                      prefetch={false}
                      className="-m-1 block rounded-lg p-1 outline-none focus-visible:focus-ring"
                    >
                      <AdminUserIdentity user={row} />
                    </Link>
                  </TableCell>
                  {columns === "accounts" ? (
                    <>
                      <TableCell>
                        <AdminUserBadges
                          flags={{
                            admin: row.admin,
                            banned: row.ban !== null,
                            emailVerified: row.emailVerified,
                            twoFactorEnabled: row.twoFactorEnabled,
                          }}
                          className="flex-nowrap"
                        />
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        <time
                          dateTime={new Date(row.createdAt).toISOString()}
                          title={formatDateTime(row.createdAt)}
                        >
                          {formatDate(row.createdAt)}
                        </time>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <When value={row.lastActiveAt} now={now} />
                      </TableCell>
                      <TableCell className={NUMERIC}>
                        {formatCost(row.spendNanoUsd)}
                      </TableCell>
                    </>
                  ) : (
                    <>
                      <TableCell className={NUMERIC}>
                        {formatCount(row.turns)}
                      </TableCell>
                      <TableCell className={NUMERIC}>
                        <span title={formatCount(row.tokens)}>
                          {formatTokens(row.tokens)}
                        </span>
                      </TableCell>
                      <TableCell className={cn(NUMERIC, "font-medium")}>
                        {formatCost(row.spendNanoUsd)}
                      </TableCell>
                      <TableCell className={NUMERIC}>
                        <TodayCell row={row} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <When value={row.lastActiveAt} now={now} />
                      </TableCell>
                    </>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {list.total > 0 ? (
        <AdminPagination
          page={list.page}
          pageCount={list.pageCount}
          pageSize={list.pageSize}
          total={list.total}
          noun={list.total === 1 ? "user" : "users"}
          hrefFor={(page) => hrefFor({ ...filters, page })}
          onPage={(page) => onChange({ ...filters, page })}
          pageSizes={PAGE_SIZES}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
      {columns === "usage" &&
      list.rows.some((row) => row.customCapNanoUsd !== null) ? (
        <p className="text-muted-foreground text-xs">
          * A custom daily cap set by an admin. Today is the UTC day.
        </p>
      ) : null}
    </div>
  );
}

function NoRows({
  list,
  narrowed,
  emptyHint,
  onClear,
  onFirstPage,
}: {
  list: AdminUserListData;
  narrowed: boolean;
  emptyHint?: string;
  onClear: () => void;
  onFirstPage: () => void;
}) {
  if (list.total > 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary">
        <EmptyHeader>
          <EmptyTitle>Nothing on page {formatCount(list.page)}</EmptyTitle>
          <EmptyDescription>
            There are {formatCount(list.pageCount)} pages of results.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="tertiary" onClick={onFirstPage}>
            Go to the first page
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  if (narrowed) {
    return (
      <Empty
        className="rounded-3xl bg-surface-secondary"
        data-testid="admin-users-no-match"
      >
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle>No users match</EmptyTitle>
          <EmptyDescription>
            Try a shorter search or remove a filter.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="tertiary" onClick={onClear}>
            Clear search and filters
          </Button>
        </EmptyContent>
      </Empty>
    );
  }
  return (
    <Empty className="rounded-3xl bg-surface-secondary">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <UsersIcon />
        </EmptyMedia>
        <EmptyTitle>No users yet</EmptyTitle>
        <EmptyDescription>
          {emptyHint ?? "People who sign up will be listed here."}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

/** The table wired to the URL (`parseAdminUserFilters` on the server). */
export function AdminUsersTableContainer({
  list,
  filters,
  columns,
  now,
  defaults = DEFAULT_USER_SORT,
  emptyHint,
}: {
  list: AdminUserListData;
  filters: AdminUserFilters;
  columns: AdminUsersColumns;
  now: number;
  defaults?: AdminUserSortDefault;
  emptyHint?: string;
}) {
  const { pending, hrefWith, navigate } = useAdminUrl(ADMIN_USER_FILTER_KEYS);
  const [shown, setShown] = useOptimistic(filters);
  return (
    <AdminUsersTable
      list={list}
      filters={shown}
      columns={columns}
      now={now}
      pending={pending}
      emptyHint={emptyHint}
      hrefFor={(next) => hrefWith(adminUserFiltersToParams(next, defaults))}
      onChange={(next, options) =>
        navigate(adminUserFiltersToParams(next, defaults), {
          replace: options?.replace,
          before: () => setShown(next),
        })
      }
    />
  );
}
