"use client";

import { ScrollTextIcon, SearchXIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useOptimistic } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { AdminEventActor as Actor } from "@/lib/admin/events";
import {
  type AdminEventFilters,
  adminEventFiltersSchema,
  adminEventFiltersToParams,
} from "@/lib/admin/filters";
import {
  ADMIN_ACTION_CHOICES,
  AdminEventIcon,
  AdminEventSentence,
  type AdminEventView,
  useAdminEventFacts,
} from "./admin-event";
import { AdminPagination } from "./admin-pagination";
import { useAdminFormat } from "./use-admin-format";
import { useAdminUrl } from "./use-admin-url";

/*
 * The audit log: who did what to whom and when, newest first, with
 * filters for the action, the actor, the target account and the days.
 * Like the users list it is controlled (`filters` in, `onChange` out) and
 * the container keeps it in the URL; the rows stay, dimmed, while the
 * next ones load.
 */

export interface AdminAuditListData {
  rows: readonly AdminEventView[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

const KEYS = Object.keys(adminEventFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;

function narrowed(filters: AdminEventFilters) {
  return Boolean(
    filters.action ||
      filters.actor ||
      filters.target ||
      filters.from ||
      filters.to,
  );
}

function AuditFilters({
  filters,
  actors,
  onChange,
}: {
  filters: AdminEventFilters;
  actors: readonly Actor[];
  onChange: (next: AdminEventFilters) => void;
}) {
  const t = useTranslations("admin.audit");
  const tEvents = useTranslations("admin.events");
  const id = useId();
  const set = (patch: Partial<AdminEventFilters>) =>
    onChange({ ...filters, ...patch, page: 1 });
  const day = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  const knownActor = actors.some((actor) => actor.value === filters.actor);
  const clear = () => onChange({ page: 1, pageSize: filters.pageSize });
  return (
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
      <label htmlFor={`${id}-action`} className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">
          {t("filters.action")}
        </span>
        <NativeSelect
          id={`${id}-action`}
          value={filters.action ?? ""}
          onChange={(event) => set({ action: event.target.value || undefined })}
          className="w-full sm:w-44 [&>select]:text-base sm:[&>select]:text-sm"
        >
          <NativeSelectOption value="">
            {t("filters.anyAction")}
          </NativeSelectOption>
          {ADMIN_ACTION_CHOICES.map((choice) => (
            <NativeSelectOption key={choice.value} value={choice.value}>
              {tEvents(`actions.${choice.key}`)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      <label htmlFor={`${id}-actor`} className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">{t("filters.by")}</span>
        <NativeSelect
          id={`${id}-actor`}
          value={filters.actor ?? ""}
          onChange={(event) => set({ actor: event.target.value || undefined })}
          className="w-full sm:w-56 [&>select]:text-base sm:[&>select]:text-sm"
        >
          <NativeSelectOption value="">
            {t("filters.anyone")}
          </NativeSelectOption>
          {filters.actor && !knownActor ? (
            <NativeSelectOption value={filters.actor}>
              {filters.actor}
            </NativeSelectOption>
          ) : null}
          {actors.map((actor) => (
            <NativeSelectOption key={actor.value} value={actor.value}>
              {actor.value === "cli" ? tEvents("cli") : actor.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </label>
      <label htmlFor={`${id}-from`} className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">
          {t("filters.from")}
        </span>
        <Input
          id={`${id}-from`}
          type="date"
          value={filters.from ?? ""}
          max={filters.to}
          onChange={(event) => set({ from: day(event.target.value) })}
          className="h-9 tabular-nums sm:w-40"
        />
      </label>
      <label htmlFor={`${id}-to`} className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">{t("filters.to")}</span>
        <Input
          id={`${id}-to`}
          type="date"
          value={filters.to ?? ""}
          min={filters.from}
          onChange={(event) => set({ to: day(event.target.value) })}
          className="h-9 tabular-nums sm:w-40"
        />
      </label>
      {narrowed(filters) ? (
        <Button
          variant="ghost"
          onClick={clear}
          className="col-span-2 text-muted-foreground sm:col-span-1"
        >
          {t("filters.clear")}
        </Button>
      ) : null}
    </div>
  );
}

function emptyTitle(
  list: AdminAuditListData,
  filtered: boolean,
): "pageEmpty" | "noMatch" | "nothingYet" {
  if (list.total > 0) {
    return "pageEmpty";
  }
  return filtered ? "noMatch" : "nothingYet";
}

function AuditEmpty({
  list,
  filtered,
  onClear,
}: {
  list: AdminAuditListData;
  filtered: boolean;
  onClear: () => void;
}) {
  const t = useTranslations("admin.audit.empty");
  return (
    <Empty className="rounded-3xl bg-surface-secondary">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {filtered ? <SearchXIcon /> : <ScrollTextIcon />}
        </EmptyMedia>
        <EmptyTitle>{t(emptyTitle(list, filtered))}</EmptyTitle>
        <EmptyDescription>
          {filtered ? t("filteredHint") : t("hint")}
        </EmptyDescription>
      </EmptyHeader>
      {filtered || list.total > 0 ? (
        <EmptyContent>
          <Button variant="tertiary" onClick={onClear}>
            {t("showEverything")}
          </Button>
        </EmptyContent>
      ) : null}
    </Empty>
  );
}

function AuditRows({
  rows,
  now,
}: {
  rows: readonly AdminEventView[];
  now: number;
}) {
  const t = useTranslations("admin.audit");
  const format = useAdminFormat();
  const factsFor = useAdminEventFacts();
  return (
    <Table aria-label={t("tableLabel")}>
      <TableHeader>
        <TableRow>
          <TableHead className="w-40">{t("when")}</TableHead>
          <TableHead>{t("what")}</TableHead>
          <TableHead className="max-md:hidden">{t("from")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((event) => {
          const facts = factsFor(event);
          return (
            <TableRow key={event.id}>
              <TableCell className="whitespace-nowrap align-top tabular-nums">
                <time
                  dateTime={new Date(event.createdAt).toISOString()}
                  className="flex flex-col"
                >
                  <span>{format.relative(event.createdAt, now)}</span>
                  <span className="text-muted-foreground text-xs">
                    {format.dateTime(event.createdAt)}
                  </span>
                </time>
              </TableCell>
              <TableCell className="min-w-72 align-top">
                <div className="flex gap-3">
                  <AdminEventIcon action={event.action} className="size-7" />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="text-pretty text-muted-foreground">
                      <AdminEventSentence event={event} />
                    </p>
                    {facts.length > 0 ? (
                      <ul className="flex flex-col text-muted-foreground text-xs">
                        {facts.map((fact) => (
                          <li
                            key={fact}
                            className="text-pretty [overflow-wrap:anywhere]"
                          >
                            {fact}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap align-top font-mono text-muted-foreground text-xs max-md:hidden">
                {event.ip ?? "—"}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function AdminAuditLog({
  list,
  filters,
  actors,
  targetLabel,
  now,
  pending = false,
  onChange,
  hrefFor,
}: {
  list: AdminAuditListData;
  filters: AdminEventFilters;
  actors: readonly Actor[];
  /** The target filter's email, when known. */
  targetLabel: string | null;
  now: number;
  pending?: boolean;
  onChange: (next: AdminEventFilters) => void;
  hrefFor: (filters: AdminEventFilters) => string;
}) {
  const t = useTranslations("admin.audit");
  const clear = () => onChange({ page: 1, pageSize: filters.pageSize });
  return (
    <div className="flex flex-col gap-3" data-testid="admin-audit-log">
      <AuditFilters filters={filters} actors={actors} onChange={onChange} />
      {filters.target ? (
        <div>
          <Badge
            variant="secondary"
            size="lg"
            className="h-8 max-w-full gap-1 py-0 pe-1 font-normal"
          >
            <span className="truncate">
              {targetLabel
                ? t("about", { email: targetLabel })
                : t("aboutOneAccount")}
            </span>
            <button
              type="button"
              aria-label={t("showEveryAccount")}
              onClick={() =>
                onChange({ ...filters, target: undefined, page: 1 })
              }
              className="relative flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-150 after:absolute after:-inset-1.5 hover:bg-default-hover hover:text-foreground focus-visible:focus-ring"
            >
              <XIcon aria-hidden className="size-3.5" />
            </button>
          </Badge>
        </div>
      ) : null}
      <p
        className="flex min-h-5 items-center gap-2 text-muted-foreground text-sm tabular-nums"
        aria-live="polite"
      >
        {t("entries", { count: list.total })}
        {pending ? <Spinner size="sm" /> : null}
      </p>
      <div
        aria-busy={pending || undefined}
        data-pending={pending || undefined}
        className="transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
      >
        {list.rows.length === 0 ? (
          <AuditEmpty
            list={list}
            filtered={narrowed(filters)}
            onClear={clear}
          />
        ) : (
          <AuditRows rows={list.rows} now={now} />
        )}
      </div>
      {list.total > 0 ? (
        <AdminPagination
          page={list.page}
          pageCount={list.pageCount}
          pageSize={list.pageSize}
          total={list.total}
          noun="entries"
          hrefFor={(page) => hrefFor({ ...filters, page })}
          onPage={(page) => onChange({ ...filters, page })}
          pageSizes={PAGE_SIZES}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
    </div>
  );
}

export function AdminAuditLogContainer(
  props: Omit<
    Parameters<typeof AdminAuditLog>[0],
    "onChange" | "hrefFor" | "pending"
  >,
) {
  const { pending, hrefWith, navigate } = useAdminUrl(KEYS);
  const [shown, setShown] = useOptimistic(props.filters);
  return (
    <AdminAuditLog
      {...props}
      filters={shown}
      pending={pending}
      hrefFor={(next) => hrefWith(adminEventFiltersToParams(next))}
      onChange={(next) =>
        navigate(adminEventFiltersToParams(next), {
          before: () => setShown(next),
        })
      }
    />
  );
}
