"use client";

import { cn } from "cn";
import {
  ChevronRightIcon,
  CircleCheckIcon,
  Link2OffIcon,
  LinkIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useOptimistic, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Link } from "@/i18n/navigation";
import {
  dismissShareReports,
  restoreShare,
  takeDownShare,
} from "@/lib/admin/actions";
import {
  type AdminReportFilters,
  adminReportFiltersSchema,
  adminReportFiltersToParams,
  REPORT_STATUSES,
} from "@/lib/admin/filters";
import type {
  AdminReportEntry,
  AdminReportLink,
  AdminReportList,
} from "@/lib/admin/share-reports";
import type { ActionResult } from "@/lib/auth/action";
import { AdminPagination } from "./admin-pagination";
import { ConfirmDialog } from "./admin-user-actions";
import { AdminUserIdentity } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";
import { useAdminUrl } from "./use-admin-url";

/*
 * `/admin/reports`: chats whose public link somebody reported, one entry
 * per chat with everything said about it. Nothing of the conversation is
 * here; "Open chat" leads to the audited view at what the reporter saw (so
 * it opens on click, never on hover). The status and page live in the URL.
 */

export interface AdminReportHandlers {
  takeDownShare: typeof takeDownShare;
  restoreShare: typeof restoreShare;
  dismissShareReports: typeof dismissShareReports;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminReportHandlers = {
  takeDownShare,
  restoreShare,
  dismissShareReports,
};

const KEYS = Object.keys(adminReportFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;
/** Reports shown before "Show more". */
const SHOWN = 3;

const LINK_COLOR = {
  public: "warning",
  restricted: "default",
  removed: "danger",
  none: "default",
} as const satisfies Record<AdminReportLink, string>;

type Decision = "takeDown" | "dismiss" | "restore";

/** The list wired to the URL. */
export function AdminReportsContainer(
  props: Omit<
    Parameters<typeof AdminReports>[0],
    "onChange" | "pending" | "hrefWith"
  >,
) {
  const { pending, navigate, hrefWith } = useAdminUrl(KEYS);
  // The toggle answers at once; the rows follow.
  const [filters, setFilters] = useOptimistic(props.filters);
  return (
    <AdminReports
      {...props}
      filters={filters}
      pending={pending}
      hrefWith={hrefWith}
      onChange={(next) =>
        navigate(adminReportFiltersToParams(next), {
          before: () => setFilters(next),
        })
      }
    />
  );
}

export function AdminReports({
  list,
  filters,
  pending = false,
  adminEmail,
  handlers = SERVER_ACTIONS,
  hrefWith,
  onChange,
}: {
  list: AdminReportList;
  filters: AdminReportFilters;
  pending?: boolean;
  adminEmail?: string;
  handlers?: AdminReportHandlers;
  /** The page's URL with these list keys. */
  hrefWith: (params: URLSearchParams) => string;
  onChange: (next: AdminReportFilters) => void;
}) {
  const t = useTranslations("admin.reports");
  const tErrors = useTranslations("errors");
  const router = useRouter();
  const [asking, setAsking] = useState<Decision | null>(null);
  // Kept while the dialog closes, so its words do not vanish.
  const [target, setTarget] = useState<AdminReportEntry | null>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Run a decision: sudo, toast, refresh. The error, if any, to show. */
  async function decide(
    action: (input: {
      chatId: string;
      reportIds: string[];
    }) => Promise<ActionResult<unknown>>,
    done: "removed" | "dismissed" | "restored",
  ): Promise<string | null> {
    if (!target) {
      return null;
    }
    const { chatId } = target;
    const reportIds = target.reports.map((report) => report.id);
    try {
      const result = await runSudo(() => action({ chatId, reportIds }));
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      toast.add({ title: t(`done.${done}`), type: "success" });
      setAsking(null);
      router.refresh();
      return null;
    } catch {
      return tErrors("generic");
    }
  }

  const dialogProps = (decision: Decision) => ({
    open: asking === decision,
    onOpenChange: (open: boolean) => setAsking(open ? decision : null),
    confirmLabel: t(decision),
  });

  return (
    <div className="flex flex-col gap-4" data-testid="admin-reports">
      <ToggleGroup
        aria-label={t("statusLabel")}
        size="sm"
        value={[filters.status]}
        onValueChange={(values: unknown[]) => {
          const status = REPORT_STATUSES.find((value) =>
            values.includes(value),
          );
          if (status && status !== filters.status) {
            onChange({ ...filters, status, page: 1 });
          }
        }}
        className="max-w-full justify-start overflow-x-auto"
      >
        {REPORT_STATUSES.map((status) => (
          <ToggleGroupItem
            key={status}
            value={status}
            className="shrink-0 px-2.5"
          >
            {t(`statuses.${status}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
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
          {list.rows.map((entry) => (
            <Entry
              key={`${entry.chatId}:${entry.resolvedAt?.toISOString() ?? "open"}`}
              entry={entry}
              restorable={filters.status === "removed"}
              onAsk={(decision) => {
                setTarget(entry);
                setAsking(decision);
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
          noun="reports"
          pageSizes={PAGE_SIZES}
          hrefFor={(page) =>
            hrefWith(adminReportFiltersToParams({ ...filters, page }))
          }
          onPage={(page) => onChange({ ...filters, page })}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
      <ConfirmDialog
        {...dialogProps("takeDown")}
        icon={<Link2OffIcon />}
        title={t("confirmTakeDown.title")}
        onConfirm={() => decide(handlers.takeDownShare, "removed")}
      >
        {t("confirmTakeDown.body", {
          name: target?.owner.name.trim() || (target?.owner.email ?? ""),
        })}
      </ConfirmDialog>
      <ConfirmDialog
        {...dialogProps("dismiss")}
        icon={<CircleCheckIcon />}
        title={t("confirmDismiss.title")}
        onConfirm={() => decide(handlers.dismissShareReports, "dismissed")}
      >
        {t("confirmDismiss.body")}
      </ConfirmDialog>
      <ConfirmDialog
        {...dialogProps("restore")}
        icon={<LinkIcon />}
        title={t("confirmRestore.title")}
        onConfirm={() => decide(handlers.restoreShare, "restored")}
      >
        {t("confirmRestore.body")}
      </ConfirmDialog>
      {dialog}
    </div>
  );
}

function Entry({
  entry,
  restorable,
  onAsk,
}: {
  entry: AdminReportEntry;
  /** Its reports ended in a takedown, which can be undone. */
  restorable: boolean;
  onAsk: (decision: Decision) => void;
}) {
  const t = useTranslations("admin.reports");
  const open = entry.resolvedAt === null;
  return (
    <li
      data-testid="admin-report"
      data-chat={entry.chatId}
      data-link={entry.link}
      className="flex flex-col gap-3 border-separator-tertiary/50 border-b px-4 py-4 last:border-b-0 sm:px-5"
    >
      <div className="flex items-start justify-between gap-3">
        <Link
          href={`/admin/users/${entry.owner.id}`}
          // Account pages are heavy and per request: open on click.
          prefetch={false}
          className="min-w-0 rounded-xl outline-none hover:underline focus-visible:focus-ring"
        >
          <AdminUserIdentity user={entry.owner} />
        </Link>
        <Badge variant="soft" size="sm" color={LINK_COLOR[entry.link]}>
          {t(`links.${entry.link}`)}
        </Badge>
      </div>
      <Reports reports={entry.reports} />
      <div className="flex flex-wrap items-center gap-2">
        {open && entry.link !== "none" ? (
          <Button
            size="sm"
            variant="destructive"
            onClick={() => onAsk("takeDown")}
          >
            {t("takeDown")}
          </Button>
        ) : null}
        {open ? (
          <Button size="sm" variant="tertiary" onClick={() => onAsk("dismiss")}>
            {t("dismiss")}
          </Button>
        ) : null}
        {restorable && entry.link === "removed" ? (
          <Button size="sm" variant="tertiary" onClick={() => onAsk("restore")}>
            {t("restore")}
          </Button>
        ) : null}
        <Link
          href={`/admin/users/${entry.owner.id}/chats/${entry.chatId}?message=${entry.messageId}`}
          // Opening the chat is recorded: on click only, never on hover.
          prefetch={false}
          className="ms-auto flex items-center gap-1 rounded-lg px-1 py-1 font-medium text-muted-foreground text-xs outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring"
        >
          {t("openChat")}
          <ChevronRightIcon aria-hidden className="size-3.5 rtl:-scale-x-100" />
        </Link>
      </div>
    </li>
  );
}

function Reports({ reports }: { reports: AdminReportEntry["reports"] }) {
  const t = useTranslations("admin.reports");
  // The words the reporter chose from.
  const tReasons = useTranslations("sharing.report.reasons");
  const format = useAdminFormat();
  const [all, setAll] = useState(false);
  const shown = all ? reports : reports.slice(0, SHOWN);
  const hidden = reports.length - shown.length;
  return (
    <div className="flex flex-col items-start gap-2">
      <ul className="flex w-full flex-col gap-2">
        {shown.map((report) => (
          <li key={report.id} className="flex flex-col gap-0.5 text-sm">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-medium text-foreground">
                {tReasons(report.reason)}
              </span>
              <time
                dateTime={report.at}
                className="text-muted-foreground text-xs"
              >
                {format.dateTime(report.at)}
              </time>
            </span>
            {report.note ? (
              <span className="whitespace-pre-wrap text-pretty text-muted-foreground [overflow-wrap:anywhere]">
                {report.note}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="-mx-1 rounded-md px-1 font-medium text-muted-foreground text-xs outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring"
        >
          {t("showAll", { count: hidden })}
        </button>
      ) : null}
    </div>
  );
}
