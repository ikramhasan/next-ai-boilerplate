"use client";

import {
  ChevronRightIcon,
  MoreHorizontalIcon,
  SendIcon,
  UserRoundMinusIcon,
  UserRoundPlusIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { type FormEvent, useOptimistic, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogIcon,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { intlLocale } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import {
  inviteWaitlistEmail,
  inviteWaitlistEntries,
  removeWaitlistEntry,
} from "@/lib/admin/actions";
import {
  type AdminWaitlistFilters,
  adminWaitlistFiltersSchema,
  adminWaitlistFiltersToParams,
  WAITLIST_STATUSES,
  type WaitlistStatus,
} from "@/lib/admin/filters";
import type { WaitlistInviteResult } from "@/lib/admin/mutations";
import type { ActionResult } from "@/lib/auth/action";
import { AdminPagination } from "./admin-pagination";
import { ConfirmDialog } from "./admin-user-actions";
import { AdminUserSearch } from "./admin-user-filters";
import { useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";
import { useAdminUrl } from "./use-admin-url";

/*
 * The waitlist (`listWaitlist`): who is waiting (first come, first
 * served), who was invited, who has joined. Admins invite from here: one
 * row, a page's selection, or an address typed in. Every change asks
 * first, asks for the password when the server wants it, toasts and
 * refreshes. Filters live in the URL like the other admin lists.
 */

/** The fields of an `AdminWaitlistRow` this needs (plain JSON in stories). */
export interface AdminWaitlistListRow {
  id: string;
  email: string;
  createdAt: Date | string;
  invitedAt: Date | string | null;
  account: { id: string; createdAt: Date | string } | null;
}

export interface AdminWaitlistListData {
  rows: readonly AdminWaitlistListRow[];
  total: number;
  counts: Record<WaitlistStatus, number>;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface AdminWaitlistHandlers {
  inviteWaitlistEntries: typeof inviteWaitlistEntries;
  inviteWaitlistEmail: typeof inviteWaitlistEmail;
  removeWaitlistEntry: typeof removeWaitlistEntry;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminWaitlistHandlers = {
  inviteWaitlistEntries,
  inviteWaitlistEmail,
  removeWaitlistEntry,
};

const KEYS = Object.keys(adminWaitlistFiltersSchema.shape);
const PAGE_SIZES = [25, 50, 100] as const;

type Change = (
  next: AdminWaitlistFilters,
  options?: { replace?: boolean },
) => void;

/** How an action ended: done, refused (with why), or the prompt was closed. */
interface Outcome {
  done: boolean;
  error: string | null;
}

/** Failed addresses a toast names; the rest are counted. */
const FAILED_NAMED = 3;

/** What the open confirmation is about. */
type Ask =
  | { kind: "invite"; rows: readonly AdminWaitlistListRow[] }
  | { kind: "resend"; row: AdminWaitlistListRow }
  | { kind: "remove"; row: AdminWaitlistListRow }
  | { kind: "inviteSomeone" }
  | null;

function StatusToggle({
  filters,
  counts,
  onChange,
}: {
  filters: AdminWaitlistFilters;
  counts: AdminWaitlistListData["counts"];
  onChange: Change;
}) {
  const t = useTranslations("admin.waitlist");
  const format = useAdminFormat();
  return (
    <ToggleGroup
      aria-label={t("statusLabel")}
      size="sm"
      value={[filters.status]}
      onValueChange={(values: unknown[]) => {
        const status = WAITLIST_STATUSES.find((value) =>
          values.includes(value),
        );
        if (status && status !== filters.status) {
          onChange({ ...filters, status, page: 1 });
        }
      }}
      className="rounded-3xl bg-default max-sm:w-full max-sm:*:flex-1"
    >
      {WAITLIST_STATUSES.map((status) => (
        <ToggleGroupItem
          key={status}
          value={status}
          className="gap-1.5 px-2.5 sm:px-3"
        >
          {t(`statuses.${status}`)}
          <span className="text-muted-foreground tabular-nums">
            {format.count(counts[status])}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/**
 * Where a row stands, from its own data: an account means joined, an
 * invitation means invited. Never the selected tab: while a tab switch is
 * loading, the rows on screen are still the previous tab's.
 */
function rowStatus(row: AdminWaitlistListRow): WaitlistStatus {
  if (row.account) {
    return "joined";
  }
  return row.invitedAt ? "invited" : "waiting";
}

/** The moment a row is about in its state: joined, invited, or waiting since. */
function rowMoment(
  row: AdminWaitlistListRow,
  status: WaitlistStatus,
): Date | string {
  if (status === "joined" && row.account) {
    return row.account.createdAt;
  }
  if (status === "invited" && row.invitedAt) {
    return row.invitedAt;
  }
  return row.createdAt;
}

function WaitlistRow({
  row,
  now,
  selected,
  onSelect,
  onAsk,
}: {
  row: AdminWaitlistListRow;
  now: Date | number;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onAsk: (ask: Ask) => void;
}) {
  const t = useTranslations("admin.waitlist");
  const format = useAdminFormat();
  const status = rowStatus(row);
  const when = rowMoment(row, status);
  const time = format.relative(when, now);
  let label = time;
  if (status === "invited") {
    label = t("invitedAgo", { time });
  } else if (status === "joined") {
    label = t("joinedAgo", { time });
  }
  return (
    <li
      data-testid="admin-waitlist-row"
      data-status={status}
      className="group/row relative flex min-h-16 items-center gap-3 px-4 py-3 transition-[background-color] duration-150 ease-out hover:bg-[color-mix(in_oklab,var(--surface),var(--surface-secondary)_40%)] motion-reduce:transition-none sm:px-5"
    >
      {status === "joined" ? null : (
        <Checkbox
          checked={selected}
          onCheckedChange={(checked) => onSelect(checked === true)}
          aria-label={t("select", { email: row.email })}
          className="relative after:absolute after:-inset-2.5"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p
          className="truncate font-medium text-foreground text-sm"
          title={row.email}
        >
          {row.email}
        </p>
        <time
          dateTime={new Date(when).toISOString()}
          title={format.dateTime(when)}
          className="text-muted-foreground text-xs tabular-nums"
        >
          {label}
        </time>
      </div>
      {status === "joined" && row.account ? (
        <Link
          href={`/admin/users/${row.account.id}`}
          aria-label={t("openAccount", { email: row.email })}
          className="flex shrink-0 items-center px-1 py-0.5 text-muted-foreground outline-none transition-colors duration-150 after:absolute after:inset-0 hover:text-foreground focus-visible:after:ring-2 focus-visible:after:ring-focus focus-visible:after:ring-inset group-hover/row:text-foreground"
        >
          <ChevronRightIcon
            aria-hidden
            className="size-4 transition-transform duration-150 ease-out group-hover/row:translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
          />
        </Link>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          {status === "waiting" ? (
            <Button
              variant="tertiary"
              size="xs"
              aria-label={t("inviteRow", { email: row.email })}
              onClick={() => onAsk({ kind: "invite", rows: [row] })}
            >
              {t("invite")}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onAsk({ kind: "resend", row })}
            >
              {t("resend")}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t("more", { email: row.email })}
                  className="text-muted-foreground"
                />
              }
            >
              <MoreHorizontalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant="destructive"
                onClick={() => onAsk({ kind: "remove", row })}
              >
                <UserRoundMinusIcon />
                {t("remove")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
    </li>
  );
}

/**
 * Above the list: select the page, and invite the selection. Always the
 * same height, so the list does not move when the first box is ticked.
 */
function SelectionBar({
  rows,
  selected,
  selectable,
  pending,
  onSelectAll,
  onInvite,
}: {
  rows: readonly AdminWaitlistListRow[];
  selected: ReadonlySet<string>;
  selectable: boolean;
  pending: boolean;
  onSelectAll: (selected: boolean) => void;
  onInvite: () => void;
}) {
  const t = useTranslations("admin.waitlist");
  const count = rows.filter((row) => selected.has(row.id)).length;
  return (
    <div className="flex min-h-8 items-center gap-3 px-4 sm:px-5">
      {selectable && rows.length > 0 ? (
        <Checkbox
          checked={count > 0 && count === rows.length}
          indeterminate={count > 0 && count < rows.length}
          onCheckedChange={(checked) => onSelectAll(checked === true)}
          aria-label={t("selectPage")}
          className="relative after:absolute after:-inset-2.5"
        />
      ) : null}
      {count > 0 ? (
        <>
          <span
            className="text-muted-foreground text-sm tabular-nums"
            aria-live="polite"
          >
            {t("selected", { count })}
          </span>
          <Button
            size="xs"
            aria-label={t("inviteSelected", { count })}
            onClick={onInvite}
          >
            <SendIcon aria-hidden />
            {t("invite")}
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onSelectAll(false)}
            className="text-muted-foreground"
          >
            {t("clearSelection")}
          </Button>
        </>
      ) : null}
      {pending ? <Spinner size="sm" /> : null}
    </div>
  );
}

function InviteSomeoneDialog({
  open,
  onOpenChange,
  onInvite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInvite: (email: string) => Promise<Outcome>;
}) {
  const t = useTranslations("admin.waitlist.inviteSomeone");
  const tCommon = useTranslations("common");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const outcome = await onInvite(email.trim());
    setPending(false);
    setError(outcome.error);
    if (outcome.done) {
      setEmail("");
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!pending) {
          setError(null);
          onOpenChange(next);
        }
      }}
    >
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={submit} className="contents">
          <DialogHeader>
            <DialogIcon>
              <UserRoundPlusIcon />
            </DialogIcon>
            <DialogTitle>{t("title")}</DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <p className="text-pretty">{t("body")}</p>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="waitlist-invite-email">
                {t("email")}
              </FieldLabel>
              <Input
                id="waitlist-invite-email"
                type="email"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                aria-invalid={error ? true : undefined}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button type="submit" disabled={pending || email.trim() === ""}>
              {pending ? <Spinner /> : null}
              {t("confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The confirmations and the invite dialog. Each change asks for the
 * password when the server wants it, toasts, closes and refreshes.
 */
function WaitlistDialogs({
  ask,
  onClose,
  adminEmail,
  handlers,
}: {
  ask: Ask;
  onClose: () => void;
  adminEmail?: string;
  handlers: AdminWaitlistHandlers;
}) {
  const t = useTranslations("admin.waitlist");
  const tErrors = useTranslations("errors");
  const listFormat = new Intl.ListFormat(intlLocale(useLocale()), {
    type: "conjunction",
  });
  const router = useRouter();
  // What a closing dialog keeps showing while it animates out.
  const [shown, setShown] = useState<Ask>(null);
  if (ask !== null && ask !== shown) {
    setShown(ask);
  }
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Runs an action; on success toasts, closes and refreshes. */
  async function perform<T>(
    action: () => Promise<ActionResult<T>>,
    describe: (data: T) => { title: string; description?: string },
  ): Promise<Outcome> {
    try {
      const result = await runSudo(action);
      if (!result.ok) {
        // A cancelled password prompt is neither done nor an error.
        return {
          done: false,
          error: "cancelled" in result ? null : result.error,
        };
      }
      toast.add({ ...describe(result.data), type: "success" });
      onClose();
      router.refresh();
      return { done: true, error: null };
    } catch {
      return { done: false, error: tErrors("generic") };
    }
  }

  /** For a confirmation: its error, or null when it closes. */
  async function confirmed<T>(
    action: () => Promise<ActionResult<T>>,
    describe: (data: T) => { title: string; description?: string },
  ): Promise<string | null> {
    return (await perform(action, describe)).error;
  }

  const invited = (data: WaitlistInviteResult) => {
    const failed = data.emailFailed;
    const named = failed.slice(0, FAILED_NAMED);
    return {
      title: t("done.invited", { count: data.invited }),
      description:
        failed.length > 0
          ? t("done.emailFailed", {
              emails: listFormat.format(named),
              more: failed.length - named.length,
            })
          : undefined,
    };
  };
  const close = (open: boolean) => {
    if (!open) {
      onClose();
    }
  };
  const inviteRows = shown?.kind === "invite" ? shown.rows : [];
  const row =
    shown?.kind === "resend" || shown?.kind === "remove" ? shown.row : null;

  return (
    <>
      <ConfirmDialog
        open={ask?.kind === "invite"}
        onOpenChange={close}
        icon={<SendIcon />}
        title={t("confirmInvite.title", {
          count: inviteRows.length,
          email: inviteRows[0]?.email ?? "",
        })}
        confirmLabel={t("invite")}
        onConfirm={() =>
          confirmed(
            () =>
              handlers.inviteWaitlistEntries({
                ids: inviteRows.map((entry) => entry.id),
              }),
            invited,
          )
        }
      >
        {t("confirmInvite.body", { count: inviteRows.length })}
      </ConfirmDialog>
      <ConfirmDialog
        open={ask?.kind === "resend"}
        onOpenChange={close}
        icon={<SendIcon />}
        title={t("confirmResend.title", { email: row?.email ?? "" })}
        confirmLabel={t("confirmResend.confirm")}
        onConfirm={() =>
          confirmed(
            () => handlers.inviteWaitlistEntries({ ids: row ? [row.id] : [] }),
            invited,
          )
        }
      >
        {t("confirmResend.body")}
      </ConfirmDialog>
      <ConfirmDialog
        open={ask?.kind === "remove"}
        onOpenChange={close}
        icon={<UserRoundMinusIcon />}
        title={t("confirmRemove.title", { email: row?.email ?? "" })}
        confirmLabel={t("confirmRemove.confirm")}
        onConfirm={() =>
          confirmed(
            () => handlers.removeWaitlistEntry({ id: row?.id ?? "" }),
            () => ({ title: t("done.removed", { email: row?.email ?? "" }) }),
          )
        }
      >
        {row?.invitedAt
          ? t("confirmRemove.bodyInvited")
          : t("confirmRemove.bodyWaiting")}
      </ConfirmDialog>
      <InviteSomeoneDialog
        open={ask?.kind === "inviteSomeone"}
        onOpenChange={close}
        onInvite={(email) =>
          perform(() => handlers.inviteWaitlistEmail({ email }), invited)
        }
      />
      {dialog}
    </>
  );
}

function WaitlistRows({
  list,
  filters,
  now,
  selected,
  onSelect,
  onAsk,
}: {
  list: AdminWaitlistListData;
  filters: AdminWaitlistFilters;
  now: Date | number;
  selected: ReadonlySet<string>;
  onSelect: (id: string, selected: boolean) => void;
  onAsk: (ask: Ask) => void;
}) {
  const t = useTranslations("admin.waitlist");
  if (list.rows.length === 0) {
    return (
      <Empty className="rounded-3xl bg-surface-secondary py-10">
        <EmptyHeader>
          <EmptyTitle className="font-normal text-muted-foreground text-sm">
            {filters.q ? t("empty.noMatch") : t(`empty.${filters.status}`)}
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul
      aria-label={t("listLabel")}
      className="flex flex-col divide-y divide-separator-tertiary/50 overflow-hidden rounded-3xl bg-surface shadow-surface"
    >
      {list.rows.map((row) => (
        <WaitlistRow
          key={row.id}
          row={row}
          now={now}
          selected={selected.has(row.id)}
          onSelect={(on) => onSelect(row.id, on)}
          onAsk={onAsk}
        />
      ))}
    </ul>
  );
}

export function AdminWaitlist({
  list,
  filters,
  now,
  pending = false,
  adminEmail,
  handlers = SERVER_ACTIONS,
  defaultSelected,
  onChange,
  hrefFor,
}: {
  list: AdminWaitlistListData;
  filters: AdminWaitlistFilters;
  now: Date | number;
  pending?: boolean;
  adminEmail?: string;
  handlers?: AdminWaitlistHandlers;
  /** Stories: rows ticked on arrival. */
  defaultSelected?: readonly string[];
  onChange: Change;
  hrefFor: (filters: AdminWaitlistFilters) => string;
}) {
  const t = useTranslations("admin.waitlist");
  const [ask, setAsk] = useState<Ask>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(defaultSelected),
  );
  // A new page, filter or refresh starts with nothing selected.
  const [selectionFor, setSelectionFor] = useState(list.rows);
  if (selectionFor !== list.rows) {
    setSelectionFor(list.rows);
    setSelected(new Set());
  }

  return (
    <div className="flex flex-col gap-3" data-testid="admin-waitlist">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <AdminUserSearch
          filters={filters}
          onChange={onChange}
          label={t("searchLabel")}
          placeholder={t("searchPlaceholder")}
        />
        <StatusToggle
          filters={filters}
          counts={list.counts}
          onChange={onChange}
        />
        <Button
          variant="secondary"
          size="sm"
          aria-label={t("inviteSomeone.title")}
          onClick={() => setAsk({ kind: "inviteSomeone" })}
          className="max-sm:self-start sm:ms-auto"
        >
          <UserRoundPlusIcon aria-hidden />
          {t("inviteSomeone.button")}
        </Button>
      </div>
      <div
        aria-busy={pending || undefined}
        data-pending={pending || undefined}
        className="flex flex-col gap-2 transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
      >
        <SelectionBar
          rows={list.rows}
          selected={selected}
          selectable={list.rows.some((row) => rowStatus(row) !== "joined")}
          pending={pending}
          onSelectAll={(all) =>
            setSelected(new Set(all ? list.rows.map((row) => row.id) : []))
          }
          onInvite={() =>
            setAsk({
              kind: "invite",
              rows: list.rows.filter((row) => selected.has(row.id)),
            })
          }
        />
        <WaitlistRows
          list={list}
          filters={filters}
          now={now}
          selected={selected}
          onSelect={(id, on) =>
            setSelected((current) => {
              const next = new Set(current);
              if (on) {
                next.add(id);
              } else {
                next.delete(id);
              }
              return next;
            })
          }
          onAsk={setAsk}
        />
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
      <WaitlistDialogs
        ask={ask}
        onClose={() => setAsk(null)}
        adminEmail={adminEmail}
        handlers={handlers}
      />
    </div>
  );
}

export function AdminWaitlistContainer(
  props: Omit<
    Parameters<typeof AdminWaitlist>[0],
    "onChange" | "hrefFor" | "pending"
  >,
) {
  const { pending, hrefWith, navigate } = useAdminUrl(KEYS);
  const [shown, setShown] = useOptimistic(props.filters);
  return (
    <AdminWaitlist
      {...props}
      filters={shown}
      pending={pending}
      hrefFor={(next) => hrefWith(adminWaitlistFiltersToParams(next))}
      onChange={(next, options) =>
        navigate(adminWaitlistFiltersToParams(next), {
          replace: options?.replace,
          before: () => setShown(next),
        })
      }
    />
  );
}
