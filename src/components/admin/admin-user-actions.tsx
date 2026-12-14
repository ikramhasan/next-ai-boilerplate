"use client";

import {
  BanIcon,
  CircleCheckIcon,
  GaugeIcon,
  LogOutIcon,
  MoreHorizontalIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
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
import { formatCost } from "@/lib/ai/pricing/format";
import type { ActionResult } from "@/lib/auth/action";
import { formatDateTime } from "./admin-format";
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

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

function sentence(name: string) {
  return name.trim() || "this account";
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
      return "Something went wrong. Try again.";
    }
  }

  const disabled = disabledReason !== null;
  const who = sentence(target.name);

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
            Lift ban
          </Button>
        ) : (
          <Button
            variant="destructive-soft"
            disabled={disabled}
            onClick={() => setOpen("ban")}
          >
            <BanIcon aria-hidden />
            Ban
          </Button>
        )}
        <Button
          variant="tertiary"
          disabled={disabled}
          onClick={() => setOpen("revoke")}
          className="max-sm:hidden"
        >
          <LogOutIcon aria-hidden />
          Sign out everywhere
        </Button>
        <Button
          variant="tertiary"
          disabled={disabled}
          onClick={() => setOpen("cap")}
          className="max-sm:hidden"
        >
          <GaugeIcon aria-hidden />
          Spend cap
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={disabled}
            render={
              <Button
                variant="tertiary"
                size="icon"
                aria-label="More actions"
                className="sm:hidden"
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setOpen("revoke")}>
              <LogOutIcon />
              Sign out everywhere
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setOpen("cap")}>
              <GaugeIcon />
              Spend cap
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
              title: `Banned ${who}`,
              description: [
                `${plural(data.sessionsRevoked, "session", "sessions")} ended`,
                data.turnsStopped > 0
                  ? `${plural(data.turnsStopped, "running answer", "running answers")} stopped`
                  : null,
              ]
                .filter(Boolean)
                .join(", ")
                .concat("."),
            }),
          )
        }
      />
      <ConfirmDialog
        open={open === "unban"}
        onOpenChange={(next) => setOpen(next ? "unban" : null)}
        icon={<CircleCheckIcon />}
        title={`Lift the ban on ${who}?`}
        confirmLabel="Lift ban"
        onConfirm={() =>
          perform(
            () => handlers.unbanUser({ userId: target.id }),
            (data) => ({
              title: `Lifted the ban on ${who}`,
              description: data.wasBanned
                ? "They can sign in and chat again."
                : "The ban had already ended.",
            }),
          )
        }
      >
        They can sign in and start chats again right away. Sessions the ban
        ended stay ended; they sign in again.
      </ConfirmDialog>
      <ConfirmDialog
        open={open === "revoke"}
        onOpenChange={(next) => setOpen(next ? "revoke" : null)}
        icon={<LogOutIcon />}
        title={`Sign ${who} out everywhere?`}
        confirmLabel="Sign out everywhere"
        onConfirm={() =>
          perform(
            () => handlers.revokeUserSessions({ userId: target.id }),
            (data) => ({
              title: `Signed ${who} out`,
              description: `${plural(data.sessionsRevoked, "session", "sessions")} ended.`,
            }),
          )
        }
      >
        {target.sessions > 0
          ? `Ends ${target.sessions === 1 ? "their only session" : `all ${plural(target.sessions, "session", "sessions")}`}, on every device.`
          : "They have no active sessions right now; nothing changes for them."}{" "}
        Answers already being written finish and are saved. They can sign in
        again; ban the account to stop that.
      </ConfirmDialog>
      <CapDialog
        open={open === "cap"}
        onOpenChange={(next) => setOpen(next ? "cap" : null)}
        target={target}
        onSave={(capUsd) =>
          perform(
            () => handlers.setUserSpendCap({ userId: target.id, capUsd }),
            (data) => capToast(who, data.capNanoUsd, target.defaultCapNanoUsd),
          )
        }
      />
      {dialog}
    </div>
  );
}

function capToast(who: string, cap: number | null, defaultCap: number) {
  if (cap === null) {
    return {
      title: `${who} is back on the default cap`,
      description: `${formatCost(defaultCap)} a day, like everyone else.`,
    };
  }
  return {
    title: `Daily cap set for ${who}`,
    description:
      cap === 0
        ? "$0 a day: they cannot start new answers."
        : `${formatCost(cap)} a day, from their next message.`,
  };
}

function ConfirmDialog({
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
              Cancel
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

const BAN_LENGTHS: { value: BanLength; label: string; days?: number }[] = [
  { value: "1d", label: "1 day", days: 1 },
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
  { value: "custom", label: "Pick a day" },
  { value: "forever", label: "Until lifted" },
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

function banEndText(length: BanLength, end: Date | null, invalid: boolean) {
  if (length === "forever") {
    return "Until an admin lifts it.";
  }
  return end && !invalid
    ? `Ends ${formatDateTime(end)}.`
    : "Pick the day it ends (00:00 UTC).";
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
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="font-medium text-foreground text-sm">
        Ends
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
            {entry.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {length === "custom" ? (
        <Input
          type="date"
          aria-label="Last day of the ban (UTC)"
          min={min}
          value={day}
          onChange={(event) => onDay(event.target.value)}
          aria-invalid={invalid && day !== "" ? true : undefined}
          className="tabular-nums"
        />
      ) : null}
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {banEndText(length, end, invalid)}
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
      setError("Give a reason (only admins see it).");
      return;
    }
    if (customInvalid) {
      setError("Pick a day after today.");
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
              Ban {sentence(target.name)}?
            </DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {target.email}
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-5">
            <ul className="flex list-disc flex-col gap-1 ps-5 text-pretty">
              <li>
                {target.sessions > 0
                  ? `Signed out of ${plural(target.sessions, "session", "sessions")} at once.`
                  : "Signed out everywhere (no active sessions now)."}
              </li>
              <li>Any answer being written for them stops.</li>
              <li>
                They cannot sign in, by any method, or chat until the ban ends.
                Their chats and data are kept.
              </li>
            </ul>
            <Field
              data-invalid={error && reason.trim() === "" ? true : undefined}
            >
              <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
              <Textarea
                id={`${id}-reason`}
                required
                maxLength={500}
                rows={3}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="e.g. Automated traffic from many accounts"
                aria-invalid={error && reason.trim() === "" ? true : undefined}
                autoFocus
              />
              <FieldDescription>
                Only admins see it, in the audit log. {reason.length}/500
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
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? <Spinner /> : null}
              Ban account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CAP_PATTERN = /^\d{1,6}(\.\d{1,2})?$/;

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
  const trimmed = value.trim().replace(/^\$/, "");
  const valid = CAP_PATTERN.test(trimmed) && Number(trimmed) <= 100_000;
  const current =
    target.customCapNanoUsd === null
      ? `the default, ${formatCost(target.defaultCapNanoUsd)} a day`
      : `${formatCost(target.customCapNanoUsd)} a day (custom)`;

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
              setError("Enter dollars, like 25 or 2.50 (at most 100,000).");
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
              Daily spend cap for {sentence(target.name)}
            </DialogTitle>
            <DialogDescription>Now: {current}.</DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-3">
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor={`${id}-cap`}>Dollars per UTC day</FieldLabel>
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
                Checked before each message, from their next one. $0 stops them
                from chatting; an answer already running may finish over it.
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
                Use the default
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
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? <Spinner /> : null}
                Save cap
              </Button>
            </span>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
