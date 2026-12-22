"use client";

import { cn } from "cn";
import { CheckIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useOptimistic, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Widget,
  WidgetContent,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { Link } from "@/i18n/navigation";
import { approveReferral, rejectReferral } from "@/lib/admin/actions";
import {
  type AdminReferralFilters,
  adminReferralFiltersSchema,
  adminReferralFiltersToParams,
  REFERRAL_FILTER_STATUSES,
} from "@/lib/admin/filters";
import type {
  AdminReferralFigures,
  AdminReferralList,
  AdminReferralPerson,
  AdminReferralRow,
} from "@/lib/admin/referrals";
import type { ActionResult } from "@/lib/auth/action";
import { AdminSection } from "./admin-page";
import { AdminPagination } from "./admin-pagination";
import { AdminStat } from "./admin-stat";
import { ConfirmDialog } from "./admin-user-actions";
import { AdminUserIdentity } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";
import { useAdminUrl } from "./use-admin-url";

/*
 * `/admin/referrals`: how referrals do over the page's range, who brings
 * the most people, and everyone who came through one, with what waits for a
 * decision. The list's filter and page live in the URL, like the others.
 */

const NANO_USD_PER_CENT = 10_000_000;

function share(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null;
}

export function AdminReferralStats({
  figures,
}: {
  figures: AdminReferralFigures;
}) {
  const t = useTranslations("admin.referrals");
  const format = useAdminFormat();
  return (
    <div className="flex flex-col gap-6">
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
          <AdminStat
            label={t("stats.opened")}
            value={format.count(figures.opened)}
          />
          <AdminStat
            label={t("stats.joined")}
            value={format.count(figures.joined)}
          />
          <AdminStat
            label={t("stats.converted")}
            value={format.count(figures.converted)}
          />
          <AdminStat
            label={t("stats.rate")}
            value={format.percent(share(figures.converted, figures.joined))}
            footer={t("stats.others", {
              rate: format.percent(
                share(figures.othersConverted, figures.others),
              ),
            })}
          />
          <AdminStat
            label={t("stats.credits")}
            value={format.credits(figures.creditMicros)}
            footer={t("stats.cost", { cost: format.cost(figures.costNanoUsd) })}
          />
          <AdminStat
            label={t("stats.revenue")}
            value={format.cost(figures.revenueCents * NANO_USD_PER_CENT)}
          />
        </div>
      </div>
      {figures.topInviters.length > 0 ? (
        <Widget>
          <WidgetHeader>
            <WidgetTitle>{t("top")}</WidgetTitle>
          </WidgetHeader>
          <WidgetContent className="p-0">
            <ol className="flex flex-col">
              {figures.topInviters.map((inviter) => (
                <li
                  key={inviter.id}
                  className="flex items-center justify-between gap-3 border-separator-tertiary/50 border-b px-4 py-2.5 last:border-b-0"
                >
                  <PersonLink person={inviter} />
                  <span className="shrink-0 text-muted-foreground text-xs tabular-nums max-sm:max-w-28 max-sm:text-end">
                    {t("topCounts", {
                      joined: inviter.joined,
                      converted: inviter.converted,
                    })}
                  </span>
                </li>
              ))}
            </ol>
          </WidgetContent>
        </Widget>
      ) : null}
    </div>
  );
}

function PersonLink({ person }: { person: AdminReferralPerson }) {
  return (
    <Link
      href={`/admin/users/${person.id}`}
      // Account pages are heavy and per request: open on click.
      prefetch={false}
      className="min-w-0 rounded-xl outline-none hover:underline focus-visible:focus-ring"
    >
      <AdminUserIdentity user={person} />
    </Link>
  );
}

export interface AdminReferralHandlers {
  approveReferral: typeof approveReferral;
  rejectReferral: typeof rejectReferral;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminReferralHandlers = {
  approveReferral,
  rejectReferral,
};

const KEYS = Object.keys(adminReferralFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;

/** The list wired to the URL. */
export function AdminReferralListContainer(
  props: Omit<
    Parameters<typeof AdminReferralPeople>[0],
    "onChange" | "pending" | "hrefWith"
  >,
) {
  const { pending, navigate, hrefWith } = useAdminUrl(KEYS);
  // The toggle answers at once; the rows follow.
  const [filters, setFilters] = useOptimistic(props.filters);
  return (
    <AdminReferralPeople
      {...props}
      filters={filters}
      pending={pending}
      hrefWith={hrefWith}
      onChange={(next) =>
        navigate(adminReferralFiltersToParams(next), {
          before: () => setFilters(next),
        })
      }
    />
  );
}

export function AdminReferralPeople({
  list,
  filters,
  pending = false,
  adminEmail,
  handlers = SERVER_ACTIONS,
  hrefWith,
  onChange,
}: {
  list: AdminReferralList;
  filters: AdminReferralFilters;
  pending?: boolean;
  adminEmail?: string;
  handlers?: AdminReferralHandlers;
  /** The page's URL with these list keys. */
  hrefWith: (params: URLSearchParams) => string;
  onChange: (next: AdminReferralFilters) => void;
}) {
  const t = useTranslations("admin.referrals");
  const format = useAdminFormat();
  const router = useRouter();
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  // Kept while the dialog closes, so its words do not vanish.
  const [target, setTarget] = useState<AdminReferralRow | null>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Run a decision: sudo, toast, refresh. The error, if any, to show. */
  async function decide<T>(
    action: () => Promise<ActionResult<T>>,
    done: (data: T) => string,
  ): Promise<string | null> {
    const result = await runSudo(action);
    if (result.ok) {
      toast.add({ title: done(result.data), type: "success" });
      setAsking(null);
      router.refresh();
      return null;
    }
    return "cancelled" in result ? null : result.error;
  }

  return (
    <AdminSection
      id="referral-people"
      title={t("list")}
      actions={
        <ToggleGroup
          aria-label={t("statusLabel")}
          size="sm"
          value={[filters.status ?? "all"]}
          onValueChange={(values: unknown[]) => {
            const status = REFERRAL_FILTER_STATUSES.find((value) =>
              values.includes(value),
            );
            if (
              (status || values.includes("all")) &&
              status !== filters.status
            ) {
              onChange({ ...filters, status, page: 1 });
            }
          }}
          // Wider than a phone: it scrolls, from its start.
          className="max-w-full justify-start overflow-x-auto"
        >
          {(["all", ...REFERRAL_FILTER_STATUSES] as const).map((status) => (
            <ToggleGroupItem
              key={status}
              value={status}
              className="shrink-0 gap-1.5 px-2.5"
            >
              {t(`statuses.${status}`)}
              {status === "review" && list.inReview > 0 ? (
                <span className="tabular-nums">
                  {format.count(list.inReview)}
                </span>
              ) : null}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      }
    >
      {list.rows.length === 0 ? (
        <p className="rounded-3xl bg-surface p-5 text-muted-foreground text-sm shadow-surface">
          {t("empty")}
        </p>
      ) : (
        <ul
          aria-busy={pending}
          className={cn(
            "flex flex-col rounded-3xl bg-surface shadow-surface transition-opacity",
            pending && "opacity-60",
          )}
        >
          {list.rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              onAsk={(kind) => {
                setTarget(row);
                setAsking(kind);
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
          pageSizes={PAGE_SIZES}
          hrefFor={(page) =>
            hrefWith(adminReferralFiltersToParams({ ...filters, page }))
          }
          onPage={(page) => onChange({ ...filters, page })}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
      <ConfirmDialog
        open={asking === "approve"}
        onOpenChange={(open) => setAsking(open ? "approve" : null)}
        icon={<CheckIcon />}
        title={t("confirmApprove.title", {
          name: target?.referrer?.name ?? t("deleted"),
        })}
        confirmLabel={t("approve")}
        onConfirm={() =>
          decide(
            () => handlers.approveReferral({ id: target?.id }),
            ({ outcome }) => t(`done.${outcome}`),
          )
        }
      >
        {t("confirmApprove.body")}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === "reject"}
        onOpenChange={(open) => setAsking(open ? "reject" : null)}
        icon={<XIcon />}
        title={t("confirmReject.title")}
        confirmLabel={t("reject")}
        onConfirm={() =>
          decide(
            () => handlers.rejectReferral({ id: target?.id }),
            () => t("done.rejected"),
          )
        }
      >
        {t("confirmReject.body")}
      </ConfirmDialog>
      {dialog}
    </AdminSection>
  );
}

const STATUS_COLOR = {
  joined: "default",
  held: "accent",
  review: "warning",
  rewarded: "success",
  void: "danger",
} as const;

function Row({
  row,
  onAsk,
}: {
  row: AdminReferralRow;
  onAsk: (kind: "approve" | "reject") => void;
}) {
  const t = useTranslations("admin.referrals");
  const format = useAdminFormat();
  const inviter = row.referrer;
  const notes = [
    ...row.flags.map((flag) => t(`flags.${flag}`)),
    row.status === "held" && row.dueAt
      ? t("due", { date: format.date(row.dueAt) })
      : null,
    row.voidReason && t.has(`reasons.${row.voidReason}` as "reasons.refunded")
      ? t(`reasons.${row.voidReason}` as "reasons.refunded")
      : null,
  ].filter((note): note is string => note !== null);
  return (
    <li
      data-status={row.status}
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0 sm:px-5"
    >
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        {row.invitee ? (
          <PersonLink person={row.invitee} />
        ) : (
          <span className="text-muted-foreground text-sm">{t("deleted")}</span>
        )}
        <span className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
          {t.rich("invitedBy", {
            name: inviter ? inviter.email : t("deleted"),
            person: (chunks) =>
              inviter ? (
                <Link
                  href={`/admin/users/${inviter.id}`}
                  prefetch={false}
                  className="rounded-sm font-medium text-foreground outline-none hover:underline focus-visible:focus-ring"
                >
                  {chunks}
                </Link>
              ) : (
                chunks
              ),
          })}
          {" · "}
          {format.date(row.createdAt)}
        </span>
      </div>
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Badge variant="soft" size="sm" color={STATUS_COLOR[row.status]}>
          {t(`statuses.${row.status}`)}
        </Badge>
        {notes.length > 0 ? (
          <span className="text-muted-foreground text-xs">
            {notes.join(" · ")}
          </span>
        ) : null}
      </div>
      {row.status === "review" || row.status === "held" ? (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onAsk("approve")}
          >
            {t("approve")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onAsk("reject")}>
            {t("reject")}
          </Button>
        </div>
      ) : null}
    </li>
  );
}
