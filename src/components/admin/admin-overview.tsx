import { cn } from "cn";
import { ArrowRightIcon, PauseCircleIcon, UserXIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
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
import {
  formatCount,
  formatShare,
  plural,
} from "@/components/usage/usage-format";
import { USAGE_RANGES, type UsageRange } from "@/components/usage/usage-range";
import {
  UsageRangeBody,
  UsageRangeControl,
  UsageRangeProvider,
} from "@/components/usage/usage-range-control";
import type { AdminEventRow } from "@/lib/admin/events";
import type { AdminOverview } from "@/lib/admin/overview";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { AdminEventList } from "./admin-event";
import { formatPercent } from "./admin-format";
import { AdminDelta, AdminStat } from "./admin-stat";
import { AdminTrendChart } from "./admin-trend-chart";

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

function rangeLabel(range: UsageRange) {
  return (
    USAGE_RANGES.find((entry) => entry.value === range)?.label ?? "30 days"
  );
}

export function AdminOverviewView({
  overview,
  events,
  switches,
  now,
}: AdminOverviewProps) {
  const { users, newUsers, activeUsers, spend, turns, failures7d } = overview;
  const spendShare =
    spend.globalCapNanoUsd > 0
      ? spend.todayNanoUsd / spend.globalCapNanoUsd
      : 1;
  const failureRate = failures7d.rate;
  return (
    <div className="flex flex-col gap-6">
      <SwitchNotices switches={switches} />
      <section aria-label="Key figures" className="@container">
        <div className="grid grid-cols-2 gap-3 @3xl:grid-cols-3">
          <AdminStat
            label="Total users"
            value={formatCount(users.total)}
            delta={
              <AdminDelta
                current={users.total}
                previous={users.total - newUsers.last30d.current}
                period="30 days ago"
              />
            }
            footer={`${formatCount(newUsers.last30d.current)} joined in the last 30 days`}
          />
          <AdminStat
            label="New users · 7d"
            value={formatCount(newUsers.last7d.current)}
            delta={
              <AdminDelta
                current={newUsers.last7d.current}
                previous={newUsers.last7d.previous}
                period="the 7 days before"
              />
            }
            footer={`Today ${formatCount(newUsers.today.current)} · 30 days ${formatCount(newUsers.last30d.current)}`}
          />
          <AdminStat
            label="Active users · 7d"
            value={formatCount(activeUsers.last7d.current)}
            delta={
              <AdminDelta
                current={activeUsers.last7d.current}
                previous={activeUsers.last7d.previous}
                period="the 7 days before"
              />
            }
            footer={`Today ${formatCount(activeUsers.today.current)} · 30 days ${formatCount(activeUsers.last30d.current)}`}
          />
          <AdminStat
            label="Spend today"
            value={formatCost(spend.todayNanoUsd)}
            footer={`of the ${formatCost(spend.globalCapNanoUsd)} global daily cap · resets 00:00 UTC`}
          >
            <Progress
              size="sm"
              value={Math.min(100, spendShare * 100)}
              color={meterColor(spendShare)}
              aria-label="Spend today against the global daily cap"
              aria-valuetext={`${formatCost(spend.todayNanoUsd)} of ${formatCost(spend.globalCapNanoUsd)}`}
            />
          </AdminStat>
          <AdminStat
            label="Running now"
            value={formatCount(turns.runningNow)}
            footer={`${formatCount(turns.last30d)} turns in the last 30 days`}
          />
          <AdminStat
            label="Failure rate · 7d"
            value={formatPercent(failureRate)}
            footer={
              failures7d.ended === 0
                ? "No finished turns in the last 7 days"
                : `${formatCount(failures7d.failed)} of ${plural(failures7d.ended, "finished turn", "finished turns")}`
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
              Last {rangeLabel(overview.range)}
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
            </div>
          </UsageRangeBody>
        </section>
      </UsageRangeProvider>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>Recent admin activity</WidgetTitle>
          <Link
            href="/admin/audit"
            className="flex items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:focus-ring"
          >
            Audit log
            <ArrowRightIcon aria-hidden className="size-3" />
          </Link>
        </WidgetHeader>
        <WidgetContent>
          {events.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>Nothing yet</EmptyTitle>
                <EmptyDescription>
                  Bans, cap changes and switch flips will show up here.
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
  if (switches.signupsEnabled && switches.chatEnabled) {
    return null;
  }
  const settings = (
    <AlertAction>
      <Link
        href="/admin/settings"
        className={buttonVariants({ variant: "tertiary", size: "sm" })}
      >
        Settings
      </Link>
    </AlertAction>
  );
  return (
    <div className="flex flex-col gap-2" data-testid="admin-switch-notices">
      {switches.chatEnabled ? null : (
        <Alert variant="warning" role="status">
          <PauseCircleIcon />
          <AlertTitle>Chat is paused for everyone</AlertTitle>
          <AlertDescription>
            No one can start a new answer, admins included. Answers already
            running finish.
          </AlertDescription>
          {settings}
        </Alert>
      )}
      {switches.signupsEnabled ? null : (
        <Alert variant="warning" role="status">
          <UserXIcon />
          <AlertTitle>Sign-ups are closed</AlertTitle>
          <AlertDescription>
            No new accounts can be created. Existing accounts sign in as usual.
          </AlertDescription>
          {settings}
        </Alert>
      )}
    </div>
  );
}

function AccountsBreakdown({ users }: { users: AdminOverview["users"] }) {
  const rows: {
    label: string;
    count: number;
    href: Route;
    color: string;
  }[] = [
    {
      label: "Verified email",
      count: users.verified,
      href: "/admin/users?status=active" as Route,
      color: "var(--success)",
    },
    {
      label: "Unverified",
      count: users.unverified,
      href: "/admin/users?status=unverified" as Route,
      color: "var(--warning)",
    },
    {
      label: "Two-step on",
      count: users.twoFactor,
      href: "/admin/users?twoFactor=on" as Route,
      color: "var(--primary)",
    },
    {
      label: "Banned",
      count: users.banned,
      href: "/admin/users?status=banned" as Route,
      color: "var(--danger)",
    },
    {
      label: "Admins",
      count: users.admins,
      href: "/admin/users?role=admin" as Route,
      color: "var(--foreground)",
    },
  ];
  const share = (count: number) => (users.total > 0 ? count / users.total : 0);
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>Accounts</WidgetTitle>
        <WidgetDescription className="tabular-nums">
          {plural(users.total, "account", "accounts")}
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
                  <span className="truncate text-foreground">{row.label}</span>
                  <span className="shrink-0 tabular-nums">
                    <span className="font-medium text-foreground">
                      {formatCount(row.count)}
                    </span>{" "}
                    <span className="text-muted-foreground text-xs">
                      {formatShare(share(row.count))}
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
  const rows = [
    {
      label: "Chats",
      total: overview.chats.total,
      recent: overview.chats.last30d,
    },
    {
      label: "Messages",
      total: overview.messages.total,
      recent: overview.messages.last30d,
    },
    {
      label: "Turns",
      total: overview.turns.total,
      recent: overview.turns.last30d,
    },
  ];
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>Activity</WidgetTitle>
        <WidgetDescription>All time · last 30 days</WidgetDescription>
      </WidgetHeader>
      <WidgetContent className="p-0">
        <dl className="grid grid-cols-3 divide-x divide-separator">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex min-w-0 flex-col gap-0.5 px-4 py-3"
            >
              <dt className="text-muted-foreground text-xs">{row.label}</dt>
              <dd className="flex flex-col tabular-nums">
                <span
                  className="truncate font-semibold text-foreground text-lg"
                  title={formatCount(row.total)}
                >
                  {formatTokens(row.total)}
                </span>
                <span className="truncate text-muted-foreground text-xs">
                  +{formatTokens(row.recent)}
                </span>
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
  const deleted = row.userId === null || row.email === null;
  const className =
    "grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-xl px-2 py-2";
  const content = (
    <>
      <span className="text-center text-muted-foreground text-xs tabular-nums">
        {rank}
      </span>
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-medium text-foreground text-sm">
          {deleted ? "Deleted accounts" : row.name?.trim() || "Unnamed"}
        </span>
        <span className="truncate text-muted-foreground text-xs">
          {deleted ? "Usage kept after deletion" : row.email}
        </span>
      </span>
      <span className="flex flex-col items-end leading-tight tabular-nums">
        <span className="font-medium text-foreground text-sm">
          {formatCost(row.costNanoUsd)}
        </span>
        <span className="text-muted-foreground text-xs">
          {formatTokens(row.totalTokens)} tokens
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
      href={`/admin/users/${row.userId}` as Route}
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
  // Enough to spot an outlier; the usage page has everyone.
  const top = overview.topSpenders.slice(0, TOP_SHOWN);
  const most = top[0]?.costNanoUsd ?? 0;
  return (
    <Widget>
      <WidgetHeader>
        <WidgetTitle>Top spenders</WidgetTitle>
        <Link
          href="/admin/usage"
          className="flex items-center gap-1 rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:focus-ring"
        >
          All usage
          <ArrowRightIcon aria-hidden className="size-3" />
        </Link>
      </WidgetHeader>
      <WidgetContent className="p-2">
        {top.length === 0 ? (
          <Empty size="sm">
            <EmptyHeader>
              <EmptyTitle>No spend in this range</EmptyTitle>
              <EmptyDescription>
                Nobody has used the model in the last{" "}
                {rangeLabel(overview.range)}.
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
          By spend over the last {rangeLabel(overview.range)}
        </WidgetFooter>
      ) : null}
    </Widget>
  );
}
