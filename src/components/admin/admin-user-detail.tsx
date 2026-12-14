import { cn } from "cn";
import {
  ArrowRightIcon,
  BanIcon,
  KeyRoundIcon,
  MonitorSmartphoneIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { formatCount, plural } from "@/components/usage/usage-format";
import type {
  AdminAuthEventRow,
  AdminRunRow,
  AdminSessionRow,
  AdminUserDetail,
  Paged,
} from "@/lib/admin/user-detail";
import { isModelId, MODELS } from "@/lib/ai/models";
import { formatCost, formatTokens } from "@/lib/ai/pricing/format";
import { formatCredits } from "@/lib/credits/format";
import {
  describeUserAgent,
  formatDate,
  formatDateTime,
  formatDuration,
  formatRelative,
} from "./admin-format";
import { AdminQueryPagination } from "./admin-pagination";
import { AdminUserAvatar, AdminUserBadges } from "./admin-user-identity";

/*
 * The parts of one account's page: who they are and their state, their
 * runs (metadata only: never message text, tool payloads or titles), and
 * their security (sessions and sign-in events). From plain props.
 */

function modelName(id: string | null): string {
  if (!id) {
    return "—";
  }
  return isModelId(id) ? MODELS[id].name.replace(/^Claude /, "") : id;
}

function When({
  value,
  now,
  fallback = "Never",
}: {
  value: Date | string | null;
  now: Date | number;
  fallback?: string;
}) {
  if (!value) {
    return <span className="text-muted-foreground">{fallback}</span>;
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

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="min-w-0 text-foreground text-sm tabular-nums [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  );
}

/** Identity, status, the ban (if any) and the account's key facts. */
export function AdminUserProfile({
  detail,
  now,
}: {
  detail: AdminUserDetail;
  now: Date | number;
}) {
  const { user } = detail;
  const capShare =
    detail.effectiveCapNanoUsd > 0
      ? user.spendTodayNanoUsd / detail.effectiveCapNanoUsd
      : 1;
  return (
    <Widget data-testid="admin-user-profile">
      <WidgetContent className="flex flex-col gap-5 p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <AdminUserAvatar user={user} size="lg" className="sm:size-16" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <p className="font-medium text-foreground text-base leading-snug [overflow-wrap:anywhere]">
              {user.email}
            </p>
            <p className="text-muted-foreground text-xs max-sm:hidden">
              <span className="font-mono">{user.id}</span>
            </p>
            <AdminUserBadges
              detailed
              flags={{
                admin: user.admin,
                banned: user.ban !== null,
                emailVerified: user.emailVerified,
                twoFactorEnabled: user.twoFactorEnabled,
                customCap: user.customCapNanoUsd !== null,
              }}
              className="pt-0.5"
            />
          </div>
        </div>
        {user.ban ? (
          <div
            className="flex gap-3 rounded-2xl bg-danger-soft p-3 text-sm"
            data-testid="admin-user-ban"
          >
            <BanIcon
              aria-hidden
              className="mt-0.5 size-4 shrink-0 text-danger-soft-foreground"
            />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-medium text-danger-soft-foreground">
                Banned{" "}
                {user.ban.expiresAt ? (
                  <>until {formatDateTime(user.ban.expiresAt)}</>
                ) : (
                  "until an admin lifts it"
                )}
              </p>
              <p className="text-pretty text-foreground [overflow-wrap:anywhere]">
                {user.ban.reason}
              </p>
              <p className="text-muted-foreground text-xs">
                Since {formatDateTime(user.ban.createdAt)}
              </p>
            </div>
          </div>
        ) : null}
      </WidgetContent>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 px-4 pt-3 pb-4 sm:grid-cols-4 sm:px-5">
        <Fact label="Joined">
          <time
            dateTime={new Date(user.createdAt).toISOString()}
            title={formatDateTime(user.createdAt)}
          >
            {formatDate(user.createdAt)}
          </time>
        </Fact>
        <Fact label="Last active">
          <When value={user.lastActiveAt} now={now} />
        </Fact>
        <Fact label="Last sign-in">
          <When value={user.lastSignInAt} now={now} />
        </Fact>
        <Fact label="Signed in on">
          {plural(detail.sessions.active, "device", "devices")}
        </Fact>
        <Fact label="Spent today">
          <span className={cn(capShare >= 1 && "text-danger-soft-foreground")}>
            {formatCost(user.spendTodayNanoUsd)}
          </span>{" "}
          <span className="text-muted-foreground">
            of {formatCost(detail.effectiveCapNanoUsd)}
          </span>
        </Fact>
        <Fact label="Daily cap">
          {user.customCapNanoUsd === null ? (
            <>
              Default{" "}
              <span className="text-muted-foreground">
                {formatCost(detail.defaultCapNanoUsd)}
              </span>
            </>
          ) : (
            <>
              {formatCost(user.customCapNanoUsd)}{" "}
              <span className="text-muted-foreground">custom</span>
            </>
          )}
        </Fact>
        <Fact label="All-time spend">{formatCost(user.spendNanoUsd)}</Fact>
        <Fact label="Sign-in methods">
          Password
          {user.twoFactorEnabled ? " + two-step" : ""}
          {detail.passkeys > 0
            ? ` · ${plural(detail.passkeys, "passkey", "passkeys")}`
            : ""}
        </Fact>
        {detail.adminGrantedAt ? (
          <Fact label="Admin since">{formatDate(detail.adminGrantedAt)}</Fact>
        ) : null}
      </dl>
    </Widget>
  );
}

const STATUS_TONE: Record<
  string,
  "success" | "danger" | "warning" | "default" | "accent"
> = {
  completed: "success",
  failed: "danger",
  refused: "danger",
  stopped: "warning",
  running: "accent",
  "awaiting-approval": "accent",
  "awaiting-input": "accent",
};

const STATUS_LABEL: Record<string, string> = {
  completed: "Completed",
  failed: "Failed",
  refused: "Refused",
  stopped: "Stopped",
  running: "Running",
  "awaiting-approval": "Awaiting approval",
  "awaiting-input": "Awaiting answers",
};

const ERROR_LABEL: Record<string, string> = {
  "rate-limited": "Rate limited",
  overloaded: "Overloaded",
  refused: "Refused",
  "context-length": "Context too long",
  network: "Network",
  "spend-limit": "Spend limit",
  "out-of-credits": "Out of credits",
  paused: "Chat paused",
  generic: "Error",
};

function AdminRunStatus({ status }: { status: string }) {
  const tone = STATUS_TONE[status] ?? "default";
  return (
    <Badge
      variant={tone === "default" ? "secondary" : "soft"}
      color={tone}
      size="sm"
    >
      {STATUS_LABEL[status] ?? status}
    </Badge>
  );
}

const NUMERIC = "text-end tabular-nums whitespace-nowrap";

/** One account's runs, newest first, paged with `?runs=`. */
export function AdminRunsTable({
  runs,
  now,
}: {
  runs: Paged<AdminRunRow>;
  now: Date | number;
}) {
  if (runs.total === 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary">
        <EmptyHeader>
          <EmptyTitle>No runs yet</EmptyTitle>
          <EmptyDescription>
            Every answer they ask for (a turn) shows here with its model, cost,
            credits charged and outcome.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {runs.rows.length === 0 ? (
        <Empty className="rounded-3xl bg-surface-secondary">
          <EmptyHeader>
            <EmptyTitle>Nothing on this page</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table aria-label="Runs">
          <TableHeader>
            <TableRow>
              <TableHead className="sticky start-0 z-10 bg-surface-secondary">
                Started
              </TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className={NUMERIC}>Tokens</TableHead>
              <TableHead className={NUMERIC}>Cost</TableHead>
              <TableHead className={NUMERIC}>Credits</TableHead>
              <TableHead className={NUMERIC}>Duration</TableHead>
              <TableHead className={NUMERIC}>First token</TableHead>
              <TableHead className={NUMERIC}>Steps</TableHead>
              <TableHead className={NUMERIC}>Tools</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.rows.map((run) => {
              const fallback =
                run.servedModel !== null &&
                run.servedModel !== run.requestedModel;
              return (
                <TableRow key={run.id}>
                  <TableCell className="sticky start-0 z-10 whitespace-nowrap">
                    <When value={run.startedAt} now={now} />
                    <span className="block text-muted-foreground text-xs capitalize">
                      {run.trigger}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span title={run.requestedModel}>
                      {modelName(run.requestedModel)}
                    </span>
                    {fallback ? (
                      <span
                        className="flex items-center gap-1 text-muted-foreground text-xs"
                        title={`Served by ${run.servedModel}`}
                      >
                        <ArrowRightIcon aria-hidden className="size-3" />
                        <span className="sr-only">served by </span>
                        {modelName(run.servedModel)}
                      </span>
                    ) : (
                      <span className="block text-muted-foreground text-xs">
                        {run.effort} effort
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="flex flex-col items-start gap-0.5">
                      <AdminRunStatus status={run.status} />
                      {run.errorKind ? (
                        <span className="text-muted-foreground text-xs">
                          {ERROR_LABEL[run.errorKind] ?? run.errorKind}
                        </span>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    <span title={formatCount(run.totalTokens)}>
                      {formatTokens(run.totalTokens)}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatCost(run.costNanoUsd)}
                    {run.unpricedCalls > 0 ? (
                      <span
                        className="block text-muted-foreground text-xs"
                        title="Calls with no known price count tokens but no cost"
                      >
                        +{run.unpricedCalls} unpriced
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    <span title="What the user was charged">
                      {formatCredits(run.creditMicros)}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatDuration(run.durationMs)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatDuration(run.timeToFirstTokenMs)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatCount(run.modelCalls)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {formatCount(run.toolCalls)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <AdminQueryPagination
        param="runs"
        page={runs.page}
        pageCount={runs.pageCount}
        pageSize={runs.pageSize}
        total={runs.total}
        noun={runs.total === 1 ? "run" : "runs"}
      />
    </div>
  );
}

const AUTH_EVENT_LABEL: Record<string, string> = {
  sign_up: "Signed up",
  sign_in: "Signed in",
  sign_in_failed: "Failed sign-in",
  sign_out: "Signed out",
  two_factor_failed: "Wrong two-step code",
  password_changed: "Changed password",
  password_reset: "Reset password",
  email_verified: "Verified email",
  two_factor_enabled: "Turned on two-step",
  two_factor_disabled: "Turned off two-step",
  backup_codes_regenerated: "New backup codes",
  passkey_added: "Added a passkey",
  passkey_removed: "Removed a passkey",
  session_revoked: "Ended a session",
  sessions_revoked: "Ended other sessions",
  reauthenticated: "Confirmed password",
  avatar_changed: "Changed avatar",
  account_deleted: "Deleted account",
};

const ALARMING = new Set([
  "sign_in_failed",
  "two_factor_failed",
  "two_factor_disabled",
]);

function Device({ ip, agent }: { ip: string | null; agent: string | null }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate" title={agent ?? undefined}>
        {describeUserAgent(agent)}
      </span>
      <span
        className="truncate font-mono text-muted-foreground text-xs"
        title={ip ?? undefined}
      >
        {ip ?? "IP unknown"}
      </span>
    </span>
  );
}

/** Live sessions, then sign-in and account events (paged with `?events=`). */
export function AdminUserSecurity({
  sessions,
  events,
  now,
}: {
  sessions: { active: number; list: readonly AdminSessionRow[] };
  events: Paged<AdminAuthEventRow>;
  now: Date | number;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Widget>
        <WidgetHeader>
          <WidgetTitle>Signed-in devices</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {plural(sessions.active, "session", "sessions")}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {sessions.list.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>Not signed in anywhere</EmptyTitle>
                <EmptyDescription>
                  They need to sign in again to use the app.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col">
              {sessions.list.map((session, index) => (
                <li
                  // Sessions have no public id; their order is stable.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above.
                  key={index}
                  className="flex items-center gap-3 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-default text-muted-foreground">
                    <MonitorSmartphoneIcon aria-hidden className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <Device ip={session.ipAddress} agent={session.userAgent} />
                  </span>
                  <span className="flex shrink-0 flex-col items-end text-xs">
                    <span className="text-foreground">
                      <When value={session.lastActiveAt} now={now} />
                    </span>
                    <span className="text-muted-foreground">
                      since {formatDate(session.createdAt)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </WidgetContent>
        {sessions.active > sessions.list.length ? (
          <p className="px-4 pb-3 text-muted-foreground text-xs">
            Showing the {sessions.list.length} most recent.
          </p>
        ) : null}
      </Widget>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>Account events</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {plural(events.total, "event", "events")}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {events.rows.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>No events</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col">
              {events.rows.map((event) => (
                <li
                  key={event.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[12rem_minmax(0,1fr)_auto]"
                >
                  <span
                    className={cn(
                      "flex items-center gap-2 font-medium text-sm",
                      ALARMING.has(event.type) && "text-danger-soft-foreground",
                    )}
                  >
                    <KeyRoundIcon
                      aria-hidden
                      className="size-3.5 shrink-0 opacity-60"
                    />
                    {AUTH_EVENT_LABEL[event.type] ?? event.type}
                  </span>
                  <span className="col-span-2 row-start-2 min-w-0 text-sm sm:col-span-1 sm:row-start-auto">
                    <Device ip={event.ipAddress} agent={event.userAgent} />
                  </span>
                  <span className="row-start-1 text-end text-muted-foreground text-xs sm:row-start-auto">
                    <When value={event.createdAt} now={now} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </WidgetContent>
        {events.pageCount > 1 ? (
          <div className="px-4 pt-1 pb-3">
            <AdminQueryPagination
              param="events"
              page={events.page}
              pageCount={events.pageCount}
              pageSize={events.pageSize}
              total={events.total}
              noun="events"
            />
          </div>
        ) : null}
      </Widget>
    </div>
  );
}
