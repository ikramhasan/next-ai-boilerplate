import { cn } from "cn";
import {
  ArrowRightIcon,
  BanIcon,
  ChevronRightIcon,
  KeyRoundIcon,
  MessageSquareHeartIcon,
  MessagesSquareIcon,
  MonitorSmartphoneIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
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
import { type AppHref, Link } from "@/i18n/navigation";
import type {
  AdminAuthEventRow,
  AdminRunRow,
  AdminSessionRow,
  AdminUserDetail,
  Paged,
} from "@/lib/admin/user-detail";
import { isModelId, MODELS } from "@/lib/ai/models";
import { AdminQueryPagination } from "./admin-pagination";
import { AdminUserAvatar, AdminUserBadges } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";

/*
 * The parts of one account's page: who they are and their state, the way
 * to their chats (a count here; the titles and conversations are separate
 * pages, recorded in the audit log when opened), their runs (metadata
 * only: no message text, tool payloads or titles), and their security
 * (sessions and sign-in events). From plain props.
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
}: {
  value: Date | string | null;
  now: Date | number;
}) {
  const t = useTranslations("admin.userDetail");
  const format = useAdminFormat();
  if (!value) {
    return <span className="text-muted-foreground">{t("never")}</span>;
  }
  return (
    <time
      dateTime={new Date(value).toISOString()}
      title={format.dateTime(value)}
    >
      {format.relative(value, now)}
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
  const t = useTranslations("admin.userDetail");
  const format = useAdminFormat();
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
                {user.ban.expiresAt
                  ? t("bannedUntil", {
                      date: format.dateTime(user.ban.expiresAt),
                    })
                  : t("bannedUntilLifted")}
              </p>
              <p className="text-pretty text-foreground [overflow-wrap:anywhere]">
                {user.ban.reason}
              </p>
              <p className="text-muted-foreground text-xs">
                {t("bannedSince", {
                  date: format.dateTime(user.ban.createdAt),
                })}
              </p>
            </div>
          </div>
        ) : null}
      </WidgetContent>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 px-4 pt-3 pb-4 sm:grid-cols-4 sm:px-5">
        <Fact label={t("joined")}>
          <time
            dateTime={new Date(user.createdAt).toISOString()}
            title={format.dateTime(user.createdAt)}
          >
            {format.date(user.createdAt)}
          </time>
        </Fact>
        <Fact label={t("lastActive")}>
          <When value={user.lastActiveAt} now={now} />
        </Fact>
        <Fact label={t("lastSignIn")}>
          <When value={user.lastSignInAt} now={now} />
        </Fact>
        <Fact label={t("signedInOn")}>
          {t("devices", { count: detail.sessions.active })}
        </Fact>
        <Fact label={t("spentToday")}>
          {t.rich("spentOfCap", {
            spent: format.cost(user.spendTodayNanoUsd),
            cap: format.cost(detail.effectiveCapNanoUsd),
            figure: (chunks) => (
              <span
                className={cn(capShare >= 1 && "text-danger-soft-foreground")}
              >
                {chunks}
              </span>
            ),
            muted: (chunks) => (
              <span className="text-muted-foreground">{chunks}</span>
            ),
          })}
        </Fact>
        <Fact label={t("dailyCap")}>
          {t.rich(user.customCapNanoUsd === null ? "capDefault" : "capCustom", {
            cap: format.cost(user.customCapNanoUsd ?? detail.defaultCapNanoUsd),
            muted: (chunks) => (
              <span className="text-muted-foreground">{chunks}</span>
            ),
          })}
        </Fact>
        <Fact label={t("allTimeSpend")}>{format.cost(user.spendNanoUsd)}</Fact>
        <Fact label={t("signInMethods")}>
          {t("methods", {
            twoFactor: user.twoFactorEnabled ? "yes" : "no",
            passkeys: detail.passkeys,
          })}
        </Fact>
        {detail.adminGrantedAt ? (
          <Fact label={t("adminSince")}>
            {format.date(detail.adminGrantedAt)}
          </Fact>
        ) : null}
      </dl>
    </Widget>
  );
}

/** A card that leads to another page about this account. */
function LinkCard({
  href,
  icon,
  title,
  count,
  description,
  prefetch,
  testId,
}: {
  href: AppHref;
  icon: ReactNode;
  title: string;
  count: ReactNode;
  description: ReactNode;
  prefetch?: false;
  testId: string;
}) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      data-testid={testId}
      className="group/link flex items-center gap-3 rounded-3xl bg-surface px-4 py-3 shadow-surface outline-none transition-[background-color] duration-150 ease-out focus-visible:focus-ring hover:bg-[color-mix(in_oklab,var(--surface),var(--surface-secondary)_40%)] motion-reduce:transition-none sm:px-5"
    >
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-default text-default-foreground [&>svg]:size-4"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium text-foreground text-sm">
          {title}{" "}
          <span className="font-normal text-muted-foreground tabular-nums">
            {count}
          </span>
        </span>
        <span className="text-pretty text-muted-foreground text-xs">
          {description}
        </span>
      </span>
      <ChevronRightIcon
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 ease-out group-hover/link:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
      />
    </Link>
  );
}

/**
 * The way to the account's chats. Only a count is shown here: titles are
 * conversation content, loaded (and recorded) when the list is opened.
 */
export function AdminUserChatsLink({
  userId,
  chats,
}: {
  userId: string;
  chats: number;
}) {
  const t = useTranslations("admin.userDetail.chatsCard");
  const format = useAdminFormat();
  return (
    <LinkCard
      href={`/admin/users/${userId}/chats`}
      // Opening the list is recorded: on click only, never on hover.
      prefetch={false}
      testId="admin-user-chats-link"
      icon={<MessagesSquareIcon />}
      title={t("title")}
      count={format.count(chats)}
      description={t("description")}
    />
  );
}

/** The way to the account's ratings on the feedback page, with counts. */
export function AdminUserFeedbackLink({
  userId,
  up,
  down,
}: {
  userId: string;
  up: number;
  down: number;
}) {
  const t = useTranslations("admin.userDetail.feedbackCard");
  const format = useAdminFormat();
  const total = up + down;
  return (
    <LinkCard
      href={`/admin/feedback?user=${userId}`}
      testId="admin-user-feedback-link"
      icon={<MessageSquareHeartIcon />}
      title={t("title")}
      count={format.count(total)}
      description={total === 0 ? t("none") : t("counts", { up, down })}
    />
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

/*
 * Stored values (run status, error kind, trigger, effort, auth event type)
 * are shown through `admin.runs.*` / `admin.security.events.*`; one this
 * version does not know shows as stored. Message keys cannot hold "-", so
 * stored names are camel-cased first.
 */
function messageName(value: string): string {
  return value.replace(/[-_](\w)/g, (_, letter: string) =>
    letter.toUpperCase(),
  );
}

function AdminRunStatus({ status }: { status: string }) {
  const t = useTranslations("admin.runs.statuses");
  const key = messageName(status);
  const tone = STATUS_TONE[status] ?? "default";
  return (
    <Badge
      variant={tone === "default" ? "secondary" : "soft"}
      color={tone}
      size="sm"
    >
      {t.has(key as "completed") ? t(key as "completed") : status}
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
  const t = useTranslations("admin.runs");
  const format = useAdminFormat();
  const label = (group: "errors" | "triggers", value: string) => {
    const key = `${group}.${messageName(value)}`;
    return t.has(key as "errors.generic") ? t(key as "errors.generic") : value;
  };
  const effort = (value: string) => {
    const key = `efforts.${messageName(value)}`;
    return t.has(key as "efforts.low")
      ? t(key as "efforts.low")
      : t("efforts.other", { effort: value });
  };
  if (runs.total === 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary">
        <EmptyHeader>
          <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("emptyDescription")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {runs.rows.length === 0 ? (
        <Empty className="rounded-3xl bg-surface-secondary">
          <EmptyHeader>
            <EmptyTitle>{t("pageEmpty")}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table aria-label={t("tableLabel")}>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky start-0 z-10 bg-surface-secondary">
                {t("columns.started")}
              </TableHead>
              <TableHead>{t("columns.model")}</TableHead>
              <TableHead>{t("columns.status")}</TableHead>
              <TableHead className={NUMERIC}>{t("columns.tokens")}</TableHead>
              <TableHead className={NUMERIC}>{t("columns.cost")}</TableHead>
              <TableHead className={NUMERIC}>{t("columns.credits")}</TableHead>
              <TableHead className={NUMERIC}>{t("columns.duration")}</TableHead>
              <TableHead className={NUMERIC}>
                {t("columns.firstToken")}
              </TableHead>
              <TableHead className={NUMERIC}>{t("columns.steps")}</TableHead>
              <TableHead className={NUMERIC}>{t("columns.tools")}</TableHead>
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
                    <span className="block text-muted-foreground text-xs">
                      {label("triggers", run.trigger)}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span title={run.requestedModel}>
                      {modelName(run.requestedModel)}
                    </span>
                    {fallback ? (
                      <span
                        className="flex items-center gap-1 text-muted-foreground text-xs"
                        title={t("servedByTitle", {
                          model: run.servedModel ?? "",
                        })}
                      >
                        <ArrowRightIcon aria-hidden className="size-3" />
                        <span className="sr-only">{t("servedBy")} </span>
                        {modelName(run.servedModel)}
                      </span>
                    ) : (
                      <span className="block text-muted-foreground text-xs">
                        {effort(run.effort)}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="flex flex-col items-start gap-0.5">
                      <AdminRunStatus status={run.status} />
                      {run.errorKind ? (
                        <span className="text-muted-foreground text-xs">
                          {label("errors", run.errorKind)}
                        </span>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    <span title={format.count(run.totalTokens)}>
                      {format.tokens(run.totalTokens)}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.cost(run.costNanoUsd)}
                    {run.unpricedCalls > 0 ? (
                      <span
                        className="block text-muted-foreground text-xs"
                        title={t("unpricedTitle")}
                      >
                        {t("unpriced", {
                          count: format.count(run.unpricedCalls),
                        })}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    <span title={t("creditsTitle")}>
                      {format.credits(run.creditMicros)}
                    </span>
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.duration(run.durationMs)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.duration(run.timeToFirstTokenMs)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.count(run.modelCalls)}
                  </TableCell>
                  <TableCell className={NUMERIC}>
                    {format.count(run.toolCalls)}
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
        noun="runs"
      />
    </div>
  );
}

const ALARMING = new Set([
  "sign_in_failed",
  "two_factor_failed",
  "two_factor_disabled",
]);

function Device({ ip, agent }: { ip: string | null; agent: string | null }) {
  const t = useTranslations("admin.security");
  const format = useAdminFormat();
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate" title={agent ?? undefined}>
        {format.userAgent(agent)}
      </span>
      <span
        className="truncate font-mono text-muted-foreground text-xs"
        title={ip ?? undefined}
      >
        {ip ?? t("ipUnknown")}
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
  const t = useTranslations("admin.security");
  const format = useAdminFormat();
  const eventLabel = (type: string) => {
    const key = `events.${messageName(type)}`;
    return t.has(key as "events.signUp") ? t(key as "events.signUp") : type;
  };
  return (
    <div className="flex flex-col gap-4">
      <Widget>
        <WidgetHeader>
          <WidgetTitle>{t("devicesTitle")}</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {t("sessions", { count: sessions.active })}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {sessions.list.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>{t("noSessionsTitle")}</EmptyTitle>
                <EmptyDescription>
                  {t("noSessionsDescription")}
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
                      {t("since", { date: format.date(session.createdAt) })}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </WidgetContent>
        {sessions.active > sessions.list.length ? (
          <p className="px-4 pb-3 text-muted-foreground text-xs">
            {t("showingRecent", { count: sessions.list.length })}
          </p>
        ) : null}
      </Widget>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>{t("eventsTitle")}</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {t("eventsCount", { count: events.total })}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {events.rows.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>{t("noEvents")}</EmptyTitle>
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
                    {eventLabel(event.type)}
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
