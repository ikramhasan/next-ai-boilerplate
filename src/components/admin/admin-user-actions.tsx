"use client";

import {
  BanIcon,
  CircleCheckIcon,
  GaugeIcon,
  LogOutIcon,
  MoreHorizontalIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  banUser,
  revokeUserSessions,
  setUserSpendCap,
  unbanUser,
} from "@/lib/admin/actions";
import type { ActionResult } from "@/lib/auth/action";
import { toAsciiDigits } from "./admin-format";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * What an admin can do to an account: ban (reason required, optional end),
 * lift a ban, sign out everywhere, set or clear the daily spend cap. Each
 * asks first and says exactly what will happen, asks for the password when
 * the server wants it (`useAdminSudo`), reports the outcome in a toast and
 * refreshes the page. When the server would refuse (the target is an admin,
 * or yourself) the buttons are disabled and the reason is shown.
 */

export interface AdminUserActionTarget {
  id: string;
  name: string;
  email: string;
  banned: boolean;
  /** Live sessions now. */
  sessions: number;
  customCapNanoUsd: number | null;
  defaultCapNanoUsd: number;
}

export interface AdminUserActionHandlers {
  banUser: typeof banUser;
  unbanUser: typeof unbanUser;
  revokeUserSessions: typeof revokeUserSessions;
  setUserSpendCap: typeof setUserSpendCap;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminUserActionHandlers = {
  banUser,
  unbanUser,
  revokeUserSessions,
  setUserSpendCap,
};

type Dialogs = "ban" | "unban" | "revoke" | "cap" | null;

type ActionsT = ReturnType<typeof useTranslations<"admin.actions">>;

/** The account in a sentence: its name, or "this account". */
function sentence(name: string, t: ActionsT) {
  return name.trim() || t("thisAccount");
}

export function AdminUserActions({
  target,
  adminEmail,
  disabledReason,
  handlers = SERVER_ACTIONS,
}: {
  target: AdminUserActionTarget;
  adminEmail?: string;
  /** Why nothing can be done here (an admin, or yourself); null: allowed. */
  disabledReason: string | null;
  handlers?: AdminUserActionHandlers;
}) {
  const t = useTranslations("admin.actions");
  const tErrors = useTranslations("errors");
  const format = useAdminFormat();
  const router = useRouter();
  const [open, setOpen] = useState<Dialogs>(null);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });

  /** Runs an action; on success toasts, closes and refreshes. */
  async function perform<T>(
    action: () => Promise<ActionResult<T>>,
    describe: (data: T) => { title: string; description?: string },
  ): Promise<string | null> {
    try {
      const result = await runSudo(action);
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      const message = describe(result.data);
      toast.add({ ...message, type: "success" });
      setOpen(null);
      router.refresh();
      return null;
    } catch {
      return tErrors("generic");
    }
  }

  const disabled = disabledReason !== null;
  const who = sentence(target.name, t);

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-2">
        {target.banned ? (
          <Button
            variant="tertiary"
            disabled={disabled}
            onClick={() => setOpen("unban")}
          >
            <CircleCheckIcon aria-hidden />
            {t("liftBan")}
          </Button>
        ) : (
          <Button
            variant="destructive-soft"
            disabled={disabled}
            onClick={() => setOpen("ban")}
          >
            <BanIcon aria-hidden />
            {t("ban")}
          </Button>
        )}
        <Button
          variant="tertiary"
          disabled={disabled}
          onClick={() => setOpen("revoke")}
          className="max-sm:hidden"
        >
          <LogOutIcon aria-hidden />
          {t("signOutEverywhere")}
        </Button>
        <Button
          variant="tertiary"
          disabled={disabled}
          onClick={() => setOpen("cap")}
          className="max-sm:hidden"
        >
          <GaugeIcon aria-hidden />
          {t("spendCap")}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={disabled}
            render={
              <Button
                variant="tertiary"
                size="icon"
                aria-label={t("more")}
                className="sm:hidden"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setOpen("revoke")}>
              <LogOutIcon />
              {t("signOutEverywhere")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setOpen("cap")}>
              <GaugeIcon />
              {t("spendCap")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {disabledReason ? (
        <p
          className="max-w-sm text-pretty text-muted-foreground text-xs sm:text-end"
          data-testid="admin-actions-disabled"
        >
          {disabledReason}
        </p>
      ) : null}

      <BanDialog
        open={open === "ban"}
        onOpenChange={(next) => setOpen(next ? "ban" : null)}
        target={target}
        onBan={(reason, expiresAt) =>
          perform(
            () =>
              handlers.banUser({
                userId: target.id,
                reason,
                expiresAt: expiresAt?.toISOString() ?? null,
              }),
            (data) => ({
              title: t("banDone", { who }),
              description:
                data.turnsStopped > 0
                  ? t("banDoneDetailTurns", {
                      sessions: data.sessionsRevoked,
                      turns: data.turnsStopped,
                    })
                  : t("banDoneDetail", { sessions: data.sessionsRevoked }),
            }),
          )
        }
      />
      <ConfirmDialog
        open={open === "unban"}
        onOpenChange={(next) => setOpen(next ? "unban" : null)}
        icon={<CircleCheckIcon />}
        title={t("unbanTitle", { who })}
        confirmLabel={t("liftBan")}
        onConfirm={() =>
          perform(
            () => handlers.unbanUser({ userId: target.id }),
            (data) => ({
              title: t("unbanDone", { who }),
              description: data.wasBanned
                ? t("unbanDoneDetail")
                : t("unbanAlreadyEnded"),
            }),
          )
        }
      >
        {t("unbanBody")}
      </ConfirmDialog>
      <ConfirmDialog
        open={open === "revoke"}
        onOpenChange={(next) => setOpen(next ? "revoke" : null)}
        icon={<LogOutIcon />}
        title={t("revokeTitle", { who })}
        confirmLabel={t("signOutEverywhere")}
        onConfirm={() =>
          perform(
            () => handlers.revokeUserSessions({ userId: target.id }),
            (data) => ({
              title: t("revokeDone", { who }),
              description: t("banDoneDetail", {
                sessions: data.sessionsRevoked,
              }),
            }),
          )
        }
      >
        {t("revokeBody", { sessions: target.sessions })}
      </ConfirmDialog>
      <CapDialog
        open={open === "cap"}
        onOpenChange={(next) => setOpen(next ? "cap" : null)}
        target={target}
        onSave={(capUsd) =>
          perform(
            () => handlers.setUserSpendCap({ userId: target.id, capUsd }),
            (data) =>
              capToast(
                t,
                format,
                who,
                data.capNanoUsd,
                target.defaultCapNanoUsd,
              ),
          )
        }
      />
      {dialog}
    </div>
  );
}

function capToast(
  t: ActionsT,
  format: AdminFormat,
  who: string,
  cap: number | null,
  defaultCap: number,
) {
  if (cap === null) {
    return {
      title: t("capResetDone", { who }),
      description: t("capResetDetail", { cap: format.cost(defaultCap) }),
    };
  }
  return {
    title: t("capSetDone", { who }),
    description:
      cap === 0
        ? t("capZeroDetail", { zero: format.costTick(0) })
        : t("capSetDetail", { cap: format.cost(cap) }),
  };
}

export function ConfirmDialog({
  open,
  onOpenChange,
  icon,
  title,
  confirmLabel,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  icon: React.ReactNode;
  title: string;
  confirmLabel: string;
  onConfirm: () => Promise<string | null>;
  children: React.ReactNode;
}) {
  const tCommon = useTranslations("common");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setError(await onConfirm());
    setPending(false);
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
            <DialogIcon>{icon}</DialogIcon>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {title}
            </DialogTitle>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <p className="text-pretty">{children}</p>
            {error ? <FieldError>{error}</FieldError> : null}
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
            <Button type="submit" disabled={pending}>
              {pending ? <Spinner /> : null}
              {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type BanLength = "1d" | "7d" | "30d" | "custom" | "forever";

const BAN_LENGTHS: { value: BanLength; days?: number }[] = [
  { value: "1d", days: 1 },
  { value: "7d", days: 7 },
  { value: "30d", days: 30 },
  { value: "custom" },
  { value: "forever" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The ban's end for a choice, or null (until lifted, or no valid day). */
function banEnd(length: BanLength, day: string, now: number): Date | null {
  const preset = BAN_LENGTHS.find((entry) => entry.value === length);
  if (preset?.days) {
    return new Date(now + preset.days * DAY_MS);
  }
  if (length === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
    return new Date(`${day}T00:00:00Z`);
  }
  return null;
}

function banEndText(
  t: ActionsT,
  format: AdminFormat,
  length: BanLength,
  end: Date | null,
  invalid: boolean,
) {
  if (length === "forever") {
    return t("banEndsNever");
  }
  return end && !invalid
    ? t("banEndsOn", { date: format.dateTime(end) })
    : t("banEndsPick");
}

function banLengthLabel(t: ActionsT, entry: (typeof BAN_LENGTHS)[number]) {
  if (entry.days) {
    return t("banLengthDays", { days: entry.days });
  }
  return entry.value === "custom" ? t("banLengthPick") : t("banLengthForever");
}

function BanLengthPicker({
  length,
  onLength,
  day,
  onDay,
  end,
  invalid,
  min,
}: {
  length: BanLength;
  onLength: (length: BanLength) => void;
  day: string;
  onDay: (day: string) => void;
  end: Date | null;
  invalid: boolean;
  min: string;
}) {
  const t = useTranslations("admin.actions");
  const format = useAdminFormat();
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="font-medium text-foreground text-sm">
        {t("banEnds")}
      </span>
      <ToggleGroup
        aria-labelledby={id}
        size="sm"
        value={[length]}
        onValueChange={(values: unknown[]) => {
          const next = BAN_LENGTHS.find((entry) =>
            values.includes(entry.value),
          );
          if (next) {
            onLength(next.value);
          }
        }}
        spacing={1}
        variant="outline"
        className="w-full flex-wrap justify-start *:grow"
      >
        {BAN_LENGTHS.map((entry) => (
          <ToggleGroupItem
            key={entry.value}
            value={entry.value}
            className="px-2"
          >
            {banLengthLabel(t, entry)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {length === "custom" ? (
        <Input
          type="date"
          aria-label={t("banLastDay")}
          min={min}
          value={day}
          onChange={(event) => onDay(event.target.value)}
          aria-invalid={invalid && day !== "" ? true : undefined}
          className="tabular-nums"
        />
      ) : null}
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {banEndText(t, format, length, end, invalid)}
      </p>
    </div>
  );
}

function BanDialog({
  open,
  onOpenChange,
  target,
  onBan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: AdminUserActionTarget;
  onBan: (reason: string, expiresAt: Date | null) => Promise<string | null>;
}) {
  const t = useTranslations("admin.actions");
  const tCommon = useTranslations("common");
  const id = useId();
  const [reason, setReason] = useState("");
  const [length, setLength] = useState<BanLength>("forever");
  const [day, setDay] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read when the dialog renders (an event, not during the first paint).
  const [openedAt, setOpenedAt] = useState(0);
  if (open && openedAt === 0) {
    setOpenedAt(Date.now());
  }
  const end = banEnd(length, day, openedAt);
  const customInvalid =
    length === "custom" && (end === null || end.getTime() <= openedAt);
  const tomorrow = new Date(openedAt + DAY_MS).toISOString().slice(0, 10);

  function close(next: boolean) {
    if (pending) {
      return;
    }
    if (!next) {
      setReason("");
      setLength("forever");
      setDay("");
      setError(null);
      setOpenedAt(0);
    }
    onOpenChange(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim() === "") {
      setError(t("banReasonMissing"));
      return;
    }
    if (customInvalid) {
      setError(t("banDayInvalid"));
      return;
    }
    setPending(true);
    setError(null);
    // Presets count from the moment of the click.
    const failure = await onBan(reason.trim(), banEnd(length, day, Date.now()));
    setPending(false);
    if (failure) {
      setError(failure);
    } else {
      close(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogIcon className="bg-danger-soft text-danger-soft-foreground">
              <BanIcon />
            </DialogIcon>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {t("banTitle", { who: sentence(target.name, t) })}
            </DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {target.email}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-5">
            <ul className="flex list-disc flex-col gap-1 ps-5 text-pretty">
              <li>{t("banEffectSessions", { sessions: target.sessions })}</li>
              <li>{t("banEffectAnswers")}</li>
              <li>{t("banEffectSignIn")}</li>
            </ul>
            <Field
              data-invalid={error && reason.trim() === "" ? true : undefined}
            >
              <FieldLabel htmlFor={`${id}-reason`}>{t("banReason")}</FieldLabel>
              <Textarea
                id={`${id}-reason`}
                required
                maxLength={500}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder={t("banReasonPlaceholder")}
                aria-invalid={error && reason.trim() === "" ? true : undefined}
                autoFocus
              />
              <FieldDescription>
                {t("banReasonHint", { length: reason.length, max: 500 })}
              </FieldDescription>
            </Field>
            <BanLengthPicker
              length={length}
              onLength={setLength}
              day={day}
              onDay={setDay}
              end={end}
              invalid={customInvalid}
              min={tomorrow}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="tertiary"
              disabled={pending}
              onClick={() => close(false)}
            >
              {tCommon("actions.cancel")}
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("banConfirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CAP_PATTERN = /^\d{1,6}(\.\d{1,2})?$/;
/** The highest cap the server accepts, in dollars (`actions.ts`). */
const MAX_CAP_USD = 100_000;

function CapDialog({
  open,
  onOpenChange,
  target,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: AdminUserActionTarget;
  onSave: (capUsd: number | null) => Promise<string | null>;
}) {
  const t = useTranslations("admin.actions");
  const tCommon = useTranslations("common");
  const format = useAdminFormat();
  const id = useId();
  const initial =
    target.customCapNanoUsd === null
      ? ""
      : String(target.customCapNanoUsd / 1e9);
  const [value, setValue] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Start from the current cap each time it opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setValue(initial);
      setError(null);
    }
  }
  const trimmed = toAsciiDigits(value).trim().replace(/^\$/, "");
  const valid = CAP_PATTERN.test(trimmed) && Number(trimmed) <= MAX_CAP_USD;
  const current =
    target.customCapNanoUsd === null
      ? t("capNowDefault", { cap: format.cost(target.defaultCapNanoUsd) })
      : t("capNowCustom", { cap: format.cost(target.customCapNanoUsd) });

  function close(next: boolean) {
    if (pending) {
      return;
    }
    onOpenChange(next);
  }

  async function save(capUsd: number | null) {
    setPending(true);
    setError(null);
    const failure = await onSave(capUsd);
    setPending(false);
    if (failure) {
      setError(failure);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[420px]">
        <form
          className="contents"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) {
              setError(t("capInvalid", { max: format.count(MAX_CAP_USD) }));
              return;
            }
            save(Number(trimmed)).catch(() => undefined);
          }}
        >
          <DialogHeader>
            <DialogIcon>
              <GaugeIcon />
            </DialogIcon>
            <DialogTitle className="[overflow-wrap:anywhere]">
              {t("capTitle", { who: sentence(target.name, t) })}
            </DialogTitle>
            <DialogDescription>{t("capNow", { current })}</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-cap`}>{t("capLabel")}</FieldLabel>
              <InputGroup>
                <InputGroupAddon>$</InputGroupAddon>
                <InputGroupInput
                  id={`${id}-cap`}
                  inputMode="decimal"
                  autoFocus
                  placeholder={String(target.defaultCapNanoUsd / 1e9)}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  aria-invalid={error ? true : undefined}
                  className="tabular-nums"
                />
              </InputGroup>
              <FieldDescription>
                {t("capHint", { zero: format.costTick(0) })}
              </FieldDescription>
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
          </DialogBody>
          <DialogFooter className="justify-between">
            {target.customCapNanoUsd !== null ? (
              <Button
                type="button"
                variant="ghost"
                disabled={pending}
                onClick={() => save(null).catch(() => undefined)}
                className="me-auto"
              >
                {t("useDefault")}
              </Button>
            ) : (
              <span />
            )}
            <span className="flex gap-2">
              <Button
                type="button"
                variant="tertiary"
                disabled={pending}
                onClick={() => close(false)}
              >
                {tCommon("actions.cancel")}
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                {t("capSave")}
              </Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
