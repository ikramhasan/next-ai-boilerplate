import { cn } from "cn";
import { ArrowRightIcon, PauseCircleIcon, UserXIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetFooter,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { usageRangeDays } from "@/components/usage/usage-range";
import {
  UsageRangeBody,
  UsageRangeControl,
  UsageRangeProvider,
} from "@/components/usage/usage-range-control";
import type { AppHref } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import type { AdminEventRow } from "@/lib/admin/events";
import type { AdminOverview } from "@/lib/admin/overview";
import type { RevenueHeadline } from "@/lib/admin/revenue";
import { AdminEventList } from "./admin-event";
import { AdminDelta, AdminStat } from "./admin-stat";
import { AdminTrendChart } from "./admin-trend-chart";
import { useAdminFormat } from "./use-admin-format";

/*
 * The admin home, from plain props (the page passes the data, stories
 * pass fixtures): the switches when one is off, the numbers an operator
 * checks every day with their change against the previous period, the
 * trends over the chosen range, who the accounts are, who spends the most,
 * and what admins did lately.
 */

export interface AdminOverviewProps {
  overview: AdminOverview;
  /** The latest audit entries. */
  events: readonly AdminEventRow[];
  switches: { signupsEnabled: boolean; chatEnabled: boolean };
  /** MRR and subscribers, when paid plans are on (`billingEnabled`). */
  revenue?: RevenueHeadline | null;
  /** The render time (relative times). */
  now: Date | number;
}

const NEAR_CAP = 0.8;
const TOP_SHOWN = 6;

function meterColor(share: number): "danger" | "warning" | "primary" {
  if (share >= 1) {
    return "danger";
  }
  return share >= NEAR_CAP ? "warning" : "primary";
}

/** Failed turns: 3% is worth a look, 10% is an incident. */
function failureTone(rate: number | null): "default" | "warning" | "danger" {
  if (rate === null || rate < 0.03) {
    return "default";
  }
  return rate >= 0.1 ? "danger" : "warning";
}

export function AdminOverviewView({
  overview,
  events,
  switches,
  revenue = null,
  now,
}: AdminOverviewProps) {
  const t = useTranslations("admin.overview");
  const format = useAdminFormat();
  const { users, newUsers, activeUsers, spend, turns, failures7d } = overview;
  const spendShare =
    spend.globalCapNanoUsd > 0
      ? spend.todayNanoUsd / spend.globalCapNanoUsd
      : 1;
  const failureRate = failures7d.rate;
  return (
    <div className="flex flex-col gap-6">
      <SwitchNotices switches={switches} />
      <section aria-label={t("keyFigures")} className="@container">
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
          <AdminStat
            label={t("totalUsers")}
            value={format.count(users.total)}
            delta={
              <AdminDelta
                current={users.total}
                previous={users.total - newUsers.last30d.current}
                period={t("periods.thirtyDaysAgo")}
              />
            }
            footer={t("joined30d", { count: newUsers.last30d.current })}
          />
          <AdminStat
            label={t("newUsers7d")}
            value={format.count(newUsers.last7d.current)}
            delta={
              <AdminDelta
                current={newUsers.last7d.current}
                previous={newUsers.last7d.previous}
                period={t("periods.sevenDaysBefore")}
              />
            }
            footer={t("todayAnd30d", {
              today: format.count(newUsers.today.current),
              month: format.count(newUsers.last30d.current),
            })}
          />
          <AdminStat
            label={t("activeUsers7d")}
            value={format.count(activeUsers.last7d.current)}
            delta={
              <AdminDelta
                current={activeUsers.last7d.current}
                previous={activeUsers.last7d.previous}
                period={t("periods.sevenDaysBefore")}
              />
            }
            footer={t("todayAnd30d", {
              today: format.count(activeUsers.today.current),
              month: format.count(activeUsers.last30d.current),
            })}
          />
          <AdminStat
            label={t("spendToday")}
            value={format.cost(spend.todayNanoUsd)}
            footer={t("ofGlobalCap", {
              cap: format.cost(spend.globalCapNanoUsd),
            })}
          >
            <Progress
              size="sm"
              value={Math.min(100, spendShare * 100)}
              color={meterColor(spendShare)}
              aria-label={t("spendMeterLabel")}
              aria-valuetext={t("spentOfCap", {
                spent: format.cost(spend.todayNanoUsd),
                cap: format.cost(spend.globalCapNanoUsd),
              })}
            />
          </AdminStat>
          <AdminStat
            label={t("runningNow")}
            value={format.count(turns.runningNow)}
            footer={t("turns30d", { count: turns.last30d })}
          />
          <AdminStat
            label={t("failureRate7d")}
            value={format.percent(failureRate)}
            footer={
              failures7d.ended === 0
                ? t("noFinishedTurns")
                : t("failedOf", {
                    failed: format.count(failures7d.failed),
                    count: failures7d.ended,
                  })
            }
            tone={failureTone(failureRate)}
          />
        </div>
      </section>
      <UsageRangeProvider>
        <section
          aria-labelledby="overview-trends"
          className="@container flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h2 id="overview-trends" className="font-semibold text-base">
              {t("lastDays", { days: usageRangeDays(overview.range) })}
            </h2>
            <UsageRangeControl value={overview.range} />
          </div>
          <UsageRangeBody className="grid grid-cols-1 gap-3 @4xl:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-3 @4xl:col-span-2">
              <AdminTrendChart days={overview.series} />
              <TopSpenders overview={overview} />
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <AccountsBreakdown users={users} />
              <ActivityTotals overview={overview} />
              {revenue ? <RevenueSummary revenue={revenue} /> : null}
            </div>
          </UsageRangeBody>
        </section>
      </UsageRangeProvider>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>{t("recentActivity")}</WidgetTitle>
          <Link
            href="/admin/audit"
            className="flex items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:focus-ring"
          >
            {t("auditLog")}
            <ArrowRightIcon aria-hidden className="size-3" />
          </Link>
        </WidgetHeader>
        <WidgetContent>
          {events.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>{t("activityEmptyTitle")}</EmptyTitle>
                <EmptyDescription>
                  {t("activityEmptyDescription")}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <AdminEventList events={events} now={now} />
          )}
        </WidgetContent>
      </Widget>
    </div>
  );
}

function SwitchNotices({
  switches,
}: {
  switches: { signupsEnabled: boolean; chatEnabled: boolean };
}) {
  const t = useTranslations("admin.overview.switches");
  if (switches.signupsEnabled && switches.chatEnabled) {
    return null;
  }
  const settings = (
    <AlertAction>
      <Link
        href="/admin/settings"
        className={buttonVariants({ variant: "tertiary", size: "sm" })}
      >
        {t("settings")}
      </Link>
    </AlertAction>
  );
  return (
    <div className="flex flex-col gap-2" data-testid="admin-switch-notices">
      {switches.chatEnabled ? null : (
        <Alert variant="warning" role="status">
          <PauseCircleIcon />
          <AlertTitle>{t("chatPausedTitle")}</AlertTitle>
          <AlertDescription>{t("chatPausedDescription")}</AlertDescription>
          {settings}
        </Alert>
      )}
      {switches.signupsEnabled ? null : (
        <Alert variant="warning" role="status">
          <UserXIcon />
          <AlertTitle>{t("signupsClosedTitle")}</AlertTitle>
          <AlertDescription>{t("signupsClosedDescription")}</AlertDescription>
          {settings}
        </Alert>
      )}
    </div>
  );
}

function AccountsBreakdown({ users }: { users: AdminOverview["users"] }) {
  const t = useTranslations("admin.overview.accounts");
  const format = useAdminFormat();
  const rows: {
    label: "verified" | "unverified" | "twoFactor" | "banned" | "admins";
    count: number;
    href: AppHref;
    color: string;
  }[] = [
    {
      label: "verified",
      count: users.verified,
      href: "/admin/users?status=active",
      color: "var(--success)",
    },
    {
      label: "unverified",
      count: users.unverified,
      href: "/admin/users?status=unverified",
      color: "var(--warning)",
    },
    {
      label: "twoFactor",
      count: users.twoFactor,
      href: "/admin/users?twoFactor=on",
      color: "var(--primary)",
    },
    {
      label: "banned",
      count: users.banned,
      href: "/admin/users?status=banned",
      color: "var(--danger)",
    },
    {
      label: "admins",
      count: users.admins,
      href: "/admin/users?role=admin",
      color: "var(--foreground)",
    },
  ];
  const share = (count: number) => (users.total > 0 ? count / users.total : 0);
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
        <WidgetDescription className="tabular-nums">
          {t("count", { count: users.total })}
        </WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="flex flex-col gap-1 p-2">
        <ul className="flex flex-col">
          {rows.map((row) => (
            <li key={row.label}>
              <Link
                href={row.href}
                className="group/row flex flex-col gap-1.5 rounded-xl px-2 py-2 outline-none transition-colors duration-150 hover:bg-default/60 focus-visible:focus-ring"
              >
                <span className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-foreground">
                    {t(`rows.${row.label}`)}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    <span className="font-medium text-foreground">
                      {format.count(row.count)}
                    </span>{" "}
                    <span className="text-muted-foreground text-xs">
                      {format.share(share(row.count))}
                    </span>
                  </span>
                </span>
                <span
                  aria-hidden
                  className="h-1 overflow-hidden rounded-full bg-default"
                >
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.min(100, share(row.count) * 100)}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </WidgetContent>
    </Widget>
  );
}

function ActivityTotals({ overview }: { overview: AdminOverview }) {
  const t = useTranslations("admin.overview.activity");
  const format = useAdminFormat();
  const rows = [
    {
      label: "chats",
      total: overview.chats.total,
      recent: overview.chats.last30d,
    },
    {
      label: "messages",
      total: overview.messages.total,
      recent: overview.messages.last30d,
    },
    {
      label: "turns",
      total: overview.turns.total,
      recent: overview.turns.last30d,
    },
  ] as const;
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
        <WidgetDescription>{t("description")}</WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <dl className="grid grid-cols-3 divide-x divide-separator">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex min-w-0 flex-col gap-0.5 px-4 py-3"
            >
              <dt className="text-muted-foreground text-xs">
                {t(`rows.${row.label}`)}
              </dt>
              <dd className="flex flex-col tabular-nums">
                <span
                  className="truncate font-semibold text-foreground text-lg"
                  title={format.count(row.total)}
                >
                  {format.tokens(row.total)}
                </span>
                <span className="truncate text-muted-foreground text-xs">
                  {t("recent", { count: format.tokens(row.recent) })}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

/** MRR and subscribers against 30 days ago, and the way to the rest. */
function RevenueSummary({ revenue }: { revenue: RevenueHeadline }) {
  const t = useTranslations("admin.overview.revenue");
  const format = useAdminFormat();
  const rows = [
    {
      label: t("mrr"),
      value: format.moneyShort(revenue.mrrCents),
      current: revenue.mrrCents,
      previous: revenue.previous.mrrCents,
    },
    {
      label: t("subscribers"),
      value: format.count(revenue.subscribers),
      current: revenue.subscribers,
      previous: revenue.previous.subscribers,
    },
  ];
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
        <Link
          href="/admin/revenue"
          className="flex items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:focus-ring"
        >
          {t("details")}
          <ArrowRightIcon aria-hidden className="size-3" />
        </Link>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <dl className="grid grid-cols-2 divide-x divide-separator">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex min-w-0 flex-col gap-1 px-4 py-3"
            >
              <dt className="text-muted-foreground text-xs">{row.label}</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate font-semibold text-foreground text-lg tabular-nums">
                  {row.value}
                </span>
                <AdminDelta
                  current={row.current}
                  previous={row.previous}
                  period={t("thirtyDaysAgo")}
                />
              </dd>
            </div>
          ))}
        </dl>
      </WidgetContent>
    </Widget>
  );
}

type Spender = AdminOverview["topSpenders"][number];

/**
 * One spender. Deleted accounts (calls kept with no user) are one row that
 * links nowhere.
 */
function SpenderRow({
  row,
  rank,
  most,
}: {
  row: Spender;
  rank: number;
  most: number;
}) {
  const t = useTranslations("admin.overview.spenders");
  const format = useAdminFormat();
  const deleted = row.userId === null || row.email === null;
  const className =
    "grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2";
  const content = (
    <>
      <span className="text-center text-muted-foreground text-xs tabular-nums">
        {format.count(rank)}
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-medium text-foreground text-sm">
          {deleted ? t("deleted") : row.name?.trim() || t("unnamed")}
        </span>
        <span className="truncate text-muted-foreground text-xs">
          {deleted ? t("deletedDetail") : row.email}
        </span>
      </span>
      <span className="flex flex-col items-end leading-tight tabular-nums">
        <span className="font-medium text-foreground text-sm">
          {format.cost(row.costNanoUsd)}
        </span>
        <span className="text-muted-foreground text-xs">
          {t("tokens", { count: format.tokens(row.totalTokens) })}
        </span>
      </span>
      <span
        aria-hidden
        className="col-start-2 col-end-4 h-1 overflow-hidden rounded-full bg-default"
      >
        <span
          className="block h-full rounded-full bg-chart-2"
          style={{
            width: `${most > 0 ? Math.max(2, (row.costNanoUsd / most) * 100) : 0}%`,
          }}
        />
      </span>
    </>
  );
  if (deleted) {
    return <div className={className}>{content}</div>;
  }
  return (
    <Link
      href={`/admin/users/${row.userId}`}
      // Account pages are heavy and per request: open on click.
      prefetch={false}
      className={cn(
        className,
        "outline-none transition-colors duration-150 hover:bg-default/60 focus-visible:focus-ring",
      )}
    >
      {content}
    </Link>
  );
}

function TopSpenders({ overview }: { overview: AdminOverview }) {
  const t = useTranslations("admin.overview.spenders");
  const days = usageRangeDays(overview.range);
  // Enough to spot an outlier; the usage page has everyone.
  const top = overview.topSpenders.slice(0, TOP_SHOWN);
  const most = top[0]?.costNanoUsd ?? 0;
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>{t("title")}</WidgetTitle>
        <Link
          href="/admin/usage"
          className="flex items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:focus-ring"
        >
          {t("allUsage")}
          <ArrowRightIcon aria-hidden className="size-3" />
        </Link>
      </WidgetHeader>
      <WidgetContent className="p-2">
        {top.length === 0 ? (
          <Empty size="sm">
            <EmptyHeader>
              <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
              <EmptyDescription>
                {t("emptyDescription", { days })}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ol className="flex flex-col">
            {top.map((row, index) => (
              <li key={row.userId ?? "deleted"}>
                <SpenderRow row={row} rank={index + 1} most={most} />
              </li>
            ))}
          </ol>
        )}
      </WidgetContent>
      {top.length > 0 ? (
        <WidgetFooter className="pt-0 pb-3 text-muted-foreground text-xs">
          {t("footer", { days })}
        </WidgetFooter>
      ) : null}
    </Widget>
  );
}
