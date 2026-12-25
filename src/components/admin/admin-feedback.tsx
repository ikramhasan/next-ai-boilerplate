"use client";

import {
  ChevronRightIcon,
  MessageSquareHeartIcon,
  SearchXIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useOptimistic, useRef, useState } from "react";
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
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type AppHref, Link } from "@/i18n/navigation";
import {
  type AdminFeedbackFilters,
  adminFeedbackFiltersSchema,
  adminFeedbackFiltersToParams,
} from "@/lib/admin/filters";
import { modelDisplayName } from "@/lib/ai/models";
import type { MessageFeedbackRating } from "@/lib/feedback/types";
import { AdminPagination } from "./admin-pagination";
import { AdminUserSearch } from "./admin-user-filters";
import { type AdminIdentity, AdminUserIdentity } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";
import { useAdminUrl } from "./use-admin-url";

/*
 * Users' ratings of answers (`listAdminFeedback`), newest first: the
 * thumb, the note, who, which model, when. Nothing else of the
 * conversation is here (no title, no answer text); a row opens the chat at
 * that answer, read-only, and that view is recorded in the audit log (so
 * it opens on click, never on hover). Filters live in the URL like the
 * other admin lists; the rows stay, dimmed, while the next ones load.
 */

/** The fields of an `AdminFeedbackRow` this needs (plain JSON in stories). */
export interface AdminFeedbackListRow {
  id: string;
  rating: MessageFeedbackRating;
  comment: string | null;
  createdAt: Date | string;
  user: AdminIdentity & { id: string };
  modelId: string | null;
  chatId: string;
  messageId: string;
}

export interface AdminFeedbackListData {
  rows: readonly AdminFeedbackListRow[];
  total: number;
  totals: { up: number; down: number };
  /** The `user` filter's account (null: none, or no such account). */
  filterUser: (AdminIdentity & { id: string }) | null;
  page: number;
  pageSize: number;
  pageCount: number;
}

const KEYS = Object.keys(adminFeedbackFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;
/** A note longer than this is clamped before it is measured. */
const LONG_NOTE_CHARS = 220;

type Change = (
  next: AdminFeedbackFilters,
  options?: { replace?: boolean },
) => void;

function adminFeedbackHref(row: {
  user: { id: string };
  chatId: string;
  messageId: string;
}): AppHref {
  return `/admin/users/${row.user.id}/chats/${row.chatId}?message=${row.messageId}`;
}

function modelName(id: string): string {
  return modelDisplayName(id)?.replace(/^Claude /, "") ?? id;
}

function narrowed(filters: AdminFeedbackFilters): boolean {
  return Boolean(filters.rating || filters.note || filters.q || filters.user);
}

function cleared(filters: AdminFeedbackFilters): AdminFeedbackFilters {
  return { page: 1, pageSize: filters.pageSize };
}

function RatingToggle({
  filters,
  totals,
  onChange,
}: {
  filters: AdminFeedbackFilters;
  totals: AdminFeedbackListData["totals"];
  onChange: Change;
}) {
  const t = useTranslations("admin.feedback");
  const format = useAdminFormat();
  const options = [
    { value: "all", label: t("ratings.all"), count: totals.up + totals.down },
    { value: "up", label: t("ratings.up"), count: totals.up },
    { value: "down", label: t("ratings.down"), count: totals.down },
  ] as const;
  return (
    <ToggleGroup
      aria-label={t("ratingLabel")}
      size="sm"
      value={[filters.rating ?? "all"]}
      onValueChange={(values: unknown[]) => {
        const next = options.find((option) => values.includes(option.value));
        if (!next) {
          return;
        }
        const rating = next.value === "all" ? undefined : next.value;
        if (rating !== filters.rating) {
          onChange({ ...filters, rating, page: 1 });
        }
      }}
      className="rounded-3xl bg-default max-sm:w-full max-sm:*:flex-1"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className="gap-1.5 px-2.5 sm:px-3"
        >
          {option.label}
          <span className="text-muted-foreground tabular-nums">
            {format.count(option.count)}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function NoteToggle({
  filters,
  onChange,
}: {
  filters: AdminFeedbackFilters;
  onChange: Change;
}) {
  const t = useTranslations("admin.feedback.note");
  return (
    <ToggleGroup
      aria-label={t("label")}
      size="sm"
      value={[filters.note ? "note" : "any"]}
      onValueChange={(values: unknown[]) => {
        if (!(values.includes("note") || values.includes("any"))) {
          return;
        }
        const note = values.includes("note") ? true : undefined;
        if (note !== filters.note) {
          onChange({ ...filters, note, page: 1 });
        }
      }}
      className="rounded-3xl bg-default max-sm:w-full max-sm:*:flex-1"
    >
      <ToggleGroupItem value="any" className="px-2.5 sm:px-3">
        {t("any")}
      </ToggleGroupItem>
      <ToggleGroupItem value="note" className="px-2.5 sm:px-3">
        {t("with")}
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

function UserChip({
  filters,
  user,
  onChange,
}: {
  filters: AdminFeedbackFilters;
  user: AdminFeedbackListData["filterUser"];
  onChange: Change;
}) {
  const t = useTranslations("admin.feedback.userChip");
  if (!filters.user) {
    return null;
  }
  const label = user
    ? t("from", { name: user.name.trim() || user.email })
    : t("gone");
  return (
    <div>
      <Badge
        variant="secondary"
        size="lg"
        className="h-8 max-w-[min(24rem,100%)] gap-1 py-0 pe-1 font-normal"
      >
        <span className="truncate" title={user?.email ?? filters.user}>
          {label}
        </span>
        <button
          type="button"
          aria-label={t("clear")}
          onClick={() => onChange({ ...filters, user: undefined, page: 1 })}
          className="relative flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-150 after:absolute after:-inset-1.5 hover:bg-default-hover hover:text-foreground focus-visible:focus-ring"
        >
          <XIcon aria-hidden className="size-3.5" />
        </button>
      </Badge>
    </div>
  );
}

function RatingBadge({ rating }: { rating: MessageFeedbackRating }) {
  const t = useTranslations("admin.feedback.ratings");
  return rating === "up" ? (
    <Badge variant="soft" color="success" size="sm" data-rating="up">
      <ThumbsUpIcon aria-hidden />
      {t("up")}
    </Badge>
  ) : (
    <Badge variant="soft" color="danger" size="sm" data-rating="down">
      <ThumbsDownIcon aria-hidden />
      {t("down")}
    </Badge>
  );
}

/**
 * The note, clamped to three lines; "Show all" reads the rest in place.
 * Whether it overflows is measured (a short note on a phone can wrap past
 * three lines); a long one starts clamped so the button is there at once.
 */
export function AdminNote({ text }: { text: string }) {
  const t = useTranslations("admin.feedback");
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(
    text.length > LONG_NOTE_CHARS || text.split("\n").length > 3,
  );
  const id = useId();
  useEffect(() => {
    const element = ref.current;
    if (!element || open) {
      return;
    }
    const measure = () =>
      setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      <p
        ref={ref}
        id={id}
        data-slot="admin-feedback-comment"
        data-open={open || undefined}
        className="line-clamp-3 whitespace-pre-wrap text-pretty text-foreground text-sm [overflow-wrap:anywhere] data-open:line-clamp-none"
      >
        {text}
      </p>
      {overflows || open ? (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((value) => !value)}
          className="relative z-10 -mx-1 rounded-md px-1 font-medium text-muted-foreground text-xs outline-none transition-colors duration-150 after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:text-foreground focus-visible:focus-ring"
        >
          {open ? t("showLess") : t("showAll")}
        </button>
      ) : null}
    </div>
  );
}

/**
 * One rating. The whole row is its link (stretched over the row, so it
 * opens in a new tab, is reached with Tab, and middle-clicks like a link);
 * only "Show all" sits above it.
 */
function FeedbackRow({
  row,
  now,
}: {
  row: AdminFeedbackListRow;
  now: Date | number;
}) {
  const t = useTranslations("admin.feedback");
  const format = useAdminFormat();
  const who = row.user.name.trim() || row.user.email;
  return (
    <li
      data-testid="admin-feedback-row"
      data-rating={row.rating}
      className="group/row relative flex flex-col gap-2.5 px-4 py-3.5 transition-[background-color] duration-150 ease-out hover:bg-[color-mix(in_oklab,var(--surface),var(--surface-secondary)_40%)] motion-reduce:transition-none sm:flex-row sm:items-start sm:gap-5 sm:px-5"
    >
      <div className="flex min-w-0 flex-col gap-2 sm:w-64 sm:shrink-0">
        <AdminUserIdentity user={row.user} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-xs">
          <RatingBadge rating={row.rating} />
          {row.modelId ? (
            <>
              <span
                className="max-w-full truncate"
                title={row.modelId}
                data-slot="admin-feedback-model"
              >
                {modelName(row.modelId)}
              </span>
              <span aria-hidden>·</span>
            </>
          ) : null}
          <time
            dateTime={new Date(row.createdAt).toISOString()}
            title={format.dateTime(row.createdAt)}
            className="whitespace-nowrap tabular-nums"
          >
            {format.relative(row.createdAt, now)}
          </time>
        </div>
        {row.comment ? (
          <AdminNote text={row.comment} />
        ) : (
          <p className="text-muted-foreground/70 text-sm">{t("noNote")}</p>
        )}
      </div>
      <Link
        href={adminFeedbackHref(row)}
        // Opening the chat is recorded: on click only, never on hover.
        prefetch={false}
        aria-label={t("openChatLabel", { name: who, rating: row.rating })}
        className="flex shrink-0 items-center gap-1 self-start px-1 py-0.5 font-medium text-muted-foreground text-xs outline-none transition-colors duration-150 after:absolute after:inset-0 hover:text-foreground focus-visible:after:ring-2 focus-visible:after:ring-focus focus-visible:after:ring-inset group-hover/row:text-foreground max-sm:-mx-1"
      >
        {t("openChat")}
        <ChevronRightIcon
          aria-hidden
          className="size-3.5 transition-transform duration-150 ease-out group-hover/row:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
        />
      </Link>
    </li>
  );
}

function FeedbackEmpty({
  list,
  filtered,
  onClear,
}: {
  list: AdminFeedbackListData;
  filtered: boolean;
  onClear: () => void;
}) {
  const t = useTranslations("admin.feedback.empty");
  let state: "none" | "page" | "noMatch" = "none";
  if (list.total > 0) {
    state = "page";
  } else if (filtered) {
    state = "noMatch";
  }
  const title = t(`${state}Title`);
  const description = t(`${state}Description`);
  return (
    <Empty className="rounded-3xl bg-surface-secondary">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          {filtered ? <SearchXIcon /> : <MessageSquareHeartIcon />}
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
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

export function AdminFeedback({
  list,
  filters,
  now,
  pending = false,
  onChange,
  hrefFor,
}: {
  list: AdminFeedbackListData;
  filters: AdminFeedbackFilters;
  now: Date | number;
  pending?: boolean;
  onChange: Change;
  hrefFor: (filters: AdminFeedbackFilters) => string;
}) {
  const t = useTranslations("admin.feedback");
  const filtered = narrowed(filters);
  const clear = () => onChange(cleared(filters));
  return (
    <div className="flex flex-col gap-3" data-testid="admin-feedback">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <AdminUserSearch filters={filters} onChange={onChange} />
        <RatingToggle
          filters={filters}
          totals={list.totals}
          onChange={onChange}
        />
        <NoteToggle filters={filters} onChange={onChange} />
        {filtered ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={clear}
            className="text-muted-foreground max-sm:self-start"
          >
            {t("clearFilters")}
          </Button>
        ) : null}
      </div>
      <UserChip filters={filters} user={list.filterUser} onChange={onChange} />
      <p
        className="flex min-h-5 items-center gap-2 text-muted-foreground text-sm tabular-nums"
        aria-live="polite"
      >
        {t("count", { count: list.total })}
        {pending ? <Spinner size="sm" /> : null}
      </p>
      <div
        aria-busy={pending || undefined}
        data-pending={pending || undefined}
        className="transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
      >
        {list.rows.length === 0 ? (
          <FeedbackEmpty list={list} filtered={filtered} onClear={clear} />
        ) : (
          <ul
            aria-label={t("listLabel")}
            className="flex flex-col divide-y divide-separator-tertiary/50 overflow-hidden rounded-3xl bg-surface shadow-surface"
          >
            {list.rows.map((row) => (
              <FeedbackRow key={row.id} row={row} now={now} />
            ))}
          </ul>
        )}
      </div>
      {list.total > 0 ? (
        <AdminPagination
          page={list.page}
          pageCount={list.pageCount}
          pageSize={list.pageSize}
          total={list.total}
          noun="ratings"
          hrefFor={(page) => hrefFor({ ...filters, page })}
          onPage={(page) => onChange({ ...filters, page })}
          pageSizes={PAGE_SIZES}
          onPageSize={(pageSize) => onChange({ ...filters, pageSize, page: 1 })}
        />
      ) : null}
    </div>
  );
}

export function AdminFeedbackContainer(
  props: Omit<
    Parameters<typeof AdminFeedback>[0],
    "onChange" | "hrefFor" | "pending"
  >,
) {
  const { pending, hrefWith, navigate } = useAdminUrl(KEYS);
  const [shown, setShown] = useOptimistic(props.filters);
  return (
    <AdminFeedback
      {...props}
      filters={shown}
      pending={pending}
      hrefFor={(next) => hrefWith(adminFeedbackFiltersToParams(next))}
      onChange={(next, options) =>
        navigate(adminFeedbackFiltersToParams(next), {
          replace: options?.replace,
          before: () => setShown(next),
        })
      }
    />
  );
}
