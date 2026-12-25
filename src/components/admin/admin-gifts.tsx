"use client";

import { cn } from "cn";
import {
  CircleStopIcon,
  GiftIcon,
  MoreHorizontalIcon,
  PlusIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useOptimistic, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { toast } from "@/components/ui/toast";
import { Link } from "@/i18n/navigation";
import { createGift, endGift } from "@/lib/admin/actions";
import {
  type AdminGiftFilters,
  adminGiftFiltersSchema,
  adminGiftFiltersToParams,
} from "@/lib/admin/filters";
import type {
  AdminGiftCodeMatch,
  AdminGiftList,
  AdminGiftRow,
} from "@/lib/admin/gifts";
import { AdminGiftDialog } from "./admin-gift-dialog";
import { AdminPagination } from "./admin-pagination";
import { ConfirmDialog } from "./admin-user-actions";
import { AdminUserSearch } from "./admin-user-filters";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";
import { useAdminUrl } from "./use-admin-url";

/*
 * `/admin/gifts` (`listGifts`): every gift with how much of it is used, a
 * form to make one, and ending one. Codes are shown once, in the form's
 * answer; here only a shared code's last four characters. Searching for a
 * whole code finds its gift and says who used it.
 */

export interface AdminGiftHandlers {
  createGift: typeof createGift;
  endGift: typeof endGift;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminGiftHandlers = { createGift, endGift };

const KEYS = Object.keys(adminGiftFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;

const STATUS_COLOR = {
  active: "success",
  usedUp: "default",
  expired: "default",
  ended: "default",
} as const;

export function AdminGifts({
  list,
  filters,
  pending = false,
  adminEmail,
  handlers = SERVER_ACTIONS,
  onChange,
  hrefFor,
}: {
  list: AdminGiftList;
  filters: AdminGiftFilters;
  pending?: boolean;
  adminEmail?: string;
  handlers?: AdminGiftHandlers;
  onChange: (next: AdminGiftFilters, options?: { replace?: boolean }) => void;
  hrefFor: (filters: AdminGiftFilters) => string;
}) {
  const t = useTranslations("admin.gifts");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState(false);
  // Kept while the dialog closes, so its words do not vanish.
  const [target, setTarget] = useState<AdminGiftRow | null>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  async function end(): Promise<string | null> {
    try {
      const result = await runSudo(() =>
        handlers.endGift({ id: target?.id ?? "" }),
      );
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      toast.add({
        title: t("ended", { name: target?.name ?? "" }),
        type: "success",
      });
      setEnding(false);
      router.refresh();
      return null;
    } catch {
      return tErrors("generic");
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="admin-gifts">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <AdminUserSearch
          filters={filters}
          onChange={onChange}
          label={t("search")}
          placeholder={t("search")}
        />
        <Button
          size="sm"
          onClick={() => setCreating(true)}
          className="max-sm:self-start sm:ms-auto"
        >
          <PlusIcon aria-hidden />
          {t("new")}
        </Button>
      </div>
      {list.match ? <CodeMatch match={list.match} /> : null}
      {list.rows.length === 0 ? (
        <Empty className="rounded-3xl bg-surface-secondary py-10">
          <EmptyHeader>
            <EmptyTitle className="font-normal text-muted-foreground text-sm">
              {filters.q ? t("noMatch") : t("empty")}
            </EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul
          aria-label={t("listLabel")}
          aria-busy={pending || undefined}
          className={cn(
            "flex flex-col divide-y divide-separator-tertiary/50 rounded-3xl bg-surface shadow-surface transition-opacity duration-200 ease-out motion-reduce:transition-none",
            pending && "opacity-60",
          )}
        >
          {list.rows.map((row) => (
            <GiftRow
              key={row.id}
              row={row}
              onEnd={() => {
                setTarget(row);
                setEnding(true);
              }}
            />
          ))}
        </ul>
      )}
      {list.total > 0 ? (
        <AdminPagination
          page={list.page}
          pageCount={list.pageCount}
          pageSize={list.pageSize}
          total={list.total}
          hrefFor={(page) => hrefFor({ ...filters, page })}
          onPage={(page) => onChange({ ...filters, page })}
          pageSizes={PAGE_SIZES}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
      <AdminGiftDialog
        open={creating}
        onOpenChange={setCreating}
        markupBps={list.markupBps}
        onCreate={async (input) => {
          const result = await runSudo(() => handlers.createGift(input));
          if (result.ok) {
            router.refresh();
          }
          return result;
        }}
      />
      <ConfirmDialog
        open={ending}
        onOpenChange={setEnding}
        icon={<CircleStopIcon />}
        title={t("confirmEnd.title", { name: target?.name ?? "" })}
        confirmLabel={t("end")}
        onConfirm={end}
      >
        {t("confirmEnd.body", { codes: target?.codeCount ?? 1 })}
      </ConfirmDialog>
      {dialog}
    </div>
  );
}

/** The searched code itself: used or not, and by whom. */
function CodeMatch({ match }: { match: AdminGiftCodeMatch }) {
  const t = useTranslations("admin.gifts");
  const format = useAdminFormat();
  const by = match.redeemedBy;
  return (
    <p
      role="status"
      data-testid="admin-gift-match"
      className="px-4 text-muted-foreground text-sm [overflow-wrap:anywhere] sm:px-5"
    >
      {by
        ? t.rich("match.usedBy", {
            hint: match.hint,
            email: by.email,
            date: format.date(by.at),
            person: (chunks) => (
              <Link
                href={`/admin/users/${by.id}`}
                prefetch={false}
                className="rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:focus-ring"
              >
                {chunks}
              </Link>
            ),
          })
        : t(match.used ? "match.used" : "match.unused", { hint: match.hint })}
    </p>
  );
}

function GiftRow({ row, onEnd }: { row: AdminGiftRow; onEnd: () => void }) {
  const t = useTranslations("admin.gifts");
  const format = useAdminFormat();
  const facts = [
    t("credits", { amount: format.credits(row.creditMicros) }),
    row.hint ? `•••• ${row.hint}` : t("codes", { count: row.codeCount }),
    row.expiresAt
      ? t(row.status === "expired" ? "expiredOn" : "until", {
          // It ends as its last day does.
          date: format.date(new Date(new Date(row.expiresAt).getTime() - 1)),
        })
      : null,
  ].filter((fact) => fact !== null);
  return (
    <li
      data-testid="admin-gift-row"
      data-status={row.status}
      className="flex min-h-16 items-center gap-3 px-4 py-3 sm:px-5"
    >
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-soft-foreground max-sm:hidden"
      >
        <GiftIcon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="font-medium text-foreground text-sm [overflow-wrap:anywhere]">
          {row.name}
        </p>
        <p className="text-muted-foreground text-xs tabular-nums">
          {facts.join(" · ")}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <Badge variant="soft" size="sm" color={STATUS_COLOR[row.status]}>
          {t(`statuses.${row.status}`)}
        </Badge>
        <span className="text-muted-foreground text-xs tabular-nums">
          {t("used", {
            used: format.count(row.used),
            total: format.count(row.total),
          })}
        </span>
      </div>
      {row.status === "active" ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t("more", { name: row.name })}
                className="text-muted-foreground"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onClick={onEnd}>
              <CircleStopIcon />
              {t("end")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        // The button's width, so the columns line up.
        <span aria-hidden className="size-7 shrink-0" />
      )}
    </li>
  );
}

/** The list wired to the URL. */
export function AdminGiftsContainer(
  props: Omit<
    Parameters<typeof AdminGifts>[0],
    "onChange" | "hrefFor" | "pending"
  >,
) {
  const { pending, hrefWith, navigate } = useAdminUrl(KEYS);
  const [shown, setShown] = useOptimistic(props.filters);
  return (
    <AdminGifts
      {...props}
      filters={shown}
      pending={pending}
      hrefFor={(next) => hrefWith(adminGiftFiltersToParams(next))}
      onChange={(next, options) =>
        navigate(adminGiftFiltersToParams(next), {
          replace: options?.replace,
          before: () => setShown(next),
        })
      }
    />
  );
}
