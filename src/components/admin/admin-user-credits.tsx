"use client";

import { cn } from "cn";
import {
  CoinsIcon,
  GiftIcon,
  HourglassIcon,
  MinusIcon,
  PlusIcon,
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
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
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
  Widget,
  WidgetContent,
  WidgetDescription,
  WidgetHeader,
  WidgetTitle,
} from "@/components/ui/widget";
import { adjustUserCredits } from "@/lib/admin/actions";
import type { AdminUserCredits } from "@/lib/admin/user-detail";
import {
  MAX_CREDIT_ADJUSTMENT_CREDITS,
  MICRO_CREDITS_PER_CREDIT,
} from "@/lib/ai/limits";
import { formatCredits } from "@/lib/credits/format";
import { formatDateTime, formatRelative } from "./admin-format";
import { type ConfirmPassword, useAdminSudo } from "./use-admin-sudo";

/*
 * One account's credits: what is left, granted and used (as recorded:
 * looking never issues the sign-up grant), whether the sign-up grant was
 * issued yet, every grant with its reason and author, and the adjustment
 * (add or remove whole credits, reason required), which asks first and
 * says exactly what happens to the balance. Credits only: no message
 * text, no chat data.
 */

export interface AdminUserCreditsHandlers {
  adjustUserCredits: typeof adjustUserCredits;
  confirmPassword?: ConfirmPassword;
}

const SERVER_ACTIONS: AdminUserCreditsHandlers = { adjustUserCredits };

function creditsLabel(micros: number): string {
  return `${formatCredits(micros)} ${Math.abs(micros) === MICRO_CREDITS_PER_CREDIT ? "credit" : "credits"}`;
}

/** A signed amount: `+500`, `−250` (`formatCredits`' minus), `0`. */
function signed(micros: number): string {
  return micros > 0 ? `+${formatCredits(micros)}` : formatCredits(micros);
}

export function AdminUserCreditsPanel({
  credits,
  target,
  signupCreditMicros,
  adminEmail,
  disabledReason,
  now,
  handlers = SERVER_ACTIONS,
}: {
  credits: AdminUserCredits;
  target: { id: string; name: string; email: string; admin: boolean };
  /** The sign-up grant in force now (what an unissued grant would be). */
  signupCreditMicros: number;
  adminEmail?: string;
  /** Why credits cannot be changed here (an admin, yourself); null: allowed. */
  disabledReason: string | null;
  now: Date | number;
  handlers?: AdminUserCreditsHandlers;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { runSudo, dialog } = useAdminSudo({
    email: adminEmail,
    confirm: handlers.confirmPassword,
  });
  const { balance } = credits;
  const empty = balance.remainingMicros <= 0;
  const who = target.name.trim() || target.email;

  async function adjust(
    amountCredits: number,
    reason: string,
  ): Promise<string | null> {
    try {
      const result = await runSudo(() =>
        handlers.adjustUserCredits({
          userId: target.id,
          credits: amountCredits,
          reason,
        }),
      );
      if (!result.ok) {
        return "cancelled" in result ? null : result.error;
      }
      const amount = creditsLabel(Math.abs(result.data.amountMicros));
      toast.add({
        type: "success",
        title:
          result.data.amountMicros > 0
            ? `Added ${amount} for ${who}`
            : `Removed ${amount} from ${who}`,
        description: `Remaining: ${creditsLabel(result.data.remainingMicros)}.`,
      });
      setOpen(false);
      router.refresh();
      return null;
    } catch {
      return "Something went wrong. Try again.";
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Widget data-testid="admin-user-credits">
        <WidgetHeader>
          <WidgetTitle>Balance</WidgetTitle>
          <WidgetDescription>1 credit is $0.01</WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-muted-foreground text-xs">Remaining</span>
              <span
                className={cn(
                  "font-semibold text-4xl tabular-nums tracking-tight [overflow-wrap:anywhere]",
                  empty ? "text-danger-soft-foreground" : "text-foreground",
                )}
                data-testid="admin-credits-remaining"
              >
                {formatCredits(balance.remainingMicros)}
              </span>
              {empty ? (
                <span className="text-pretty text-danger-soft-foreground text-xs">
                  {balance.remainingMicros < 0 ? "Below zero." : "None left."}{" "}
                  {target.admin
                    ? "Admins are metered but never stopped for credits."
                    : "They cannot start an answer until credits are added."}
                </span>
              ) : null}
            </div>
            <div className="flex flex-col items-start gap-1.5 sm:items-end">
              <Button
                variant="tertiary"
                disabled={disabledReason !== null}
                onClick={() => setOpen(true)}
              >
                <CoinsIcon aria-hidden />
                Adjust credits
              </Button>
              {disabledReason ? (
                <p className="max-w-xs text-pretty text-muted-foreground text-xs sm:text-end">
                  {disabledReason}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-separator border-t pt-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Granted</dt>
              <dd className="font-semibold text-foreground text-xl tabular-nums tracking-tight [overflow-wrap:anywhere]">
                {formatCredits(balance.grantedMicros)}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-muted-foreground text-xs">Used</dt>
              <dd className="font-semibold text-foreground text-xl tabular-nums tracking-tight [overflow-wrap:anywhere]">
                {formatCredits(balance.usedMicros)}
              </dd>
            </div>
          </dl>
          {credits.signupGrantIssued ? null : (
            <div
              className="flex gap-3 rounded-2xl bg-surface-secondary p-3 text-sm"
              data-testid="admin-credits-no-signup"
            >
              <HourglassIcon
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              />
              <p className="text-pretty text-muted-foreground">
                <span className="font-medium text-foreground">
                  Sign-up credits not given yet.
                </span>{" "}
                This account has not used the chat since credits were added. It
                gets the sign-up credits in force then (now{" "}
                {creditsLabel(signupCreditMicros)}) the first time it does,
                unless its email address had them already.
              </p>
            </div>
          )}
        </WidgetContent>
      </Widget>
      <Widget>
        <WidgetHeader>
          <WidgetTitle>Grants</WidgetTitle>
          <WidgetDescription className="tabular-nums">
            {credits.grantsTotal.toLocaleString("en-US")}{" "}
            {credits.grantsTotal === 1 ? "grant" : "grants"}
          </WidgetDescription>
        </WidgetHeader>
        <WidgetContent className="p-0">
          {credits.grants.length === 0 ? (
            <Empty size="sm">
              <EmptyHeader>
                <EmptyTitle>No credits given yet</EmptyTitle>
                <EmptyDescription>
                  The sign-up credits and every change an admin makes show here.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ol className="flex flex-col" aria-label="Credit grants">
              {credits.grants.map((grant) => (
                <GrantRow key={grant.id} grant={grant} now={now} />
              ))}
            </ol>
          )}
        </WidgetContent>
        {credits.grantsTotal > credits.grants.length ? (
          <p className="px-4 pt-1 pb-3 text-muted-foreground text-xs">
            Showing the {credits.grants.length} most recent.
          </p>
        ) : null}
      </Widget>
      <AdjustDialog
        open={open}
        onOpenChange={setOpen}
        who={who}
        email={target.email}
        remainingMicros={balance.remainingMicros}
        onAdjust={adjust}
      />
      {dialog}
    </div>
  );
}

/** What the adjustment does to the balance, in words. */
function adjustEffect(
  direction: "add" | "remove",
  micros: number,
  who: string,
  remainingMicros: number,
): string {
  const amount = creditsLabel(micros);
  const after =
    direction === "add" ? remainingMicros + micros : remainingMicros - micros;
  const change =
    direction === "add"
      ? `Adds ${amount} to ${who}'s balance`
      : `Removes ${amount} from ${who}'s balance`;
  const sentence = `${change}: remaining goes from ${formatCredits(remainingMicros)} to ${formatCredits(after)}.`;
  if (direction === "add") {
    return sentence;
  }
  if (after <= 0) {
    return `${sentence} ${after < 0 ? "Below" : "At"} zero they cannot start an answer until credits are added again.`;
  }
  return `${sentence} A removal can take the balance below zero.`;
}

type Grant = AdminUserCredits["grants"][number];

function grantLook(grant: Grant) {
  if (grant.kind === "signup") {
    return {
      Icon: GiftIcon,
      tone: "bg-primary-soft text-primary-soft-foreground",
    };
  }
  return grant.amountMicros < 0
    ? { Icon: MinusIcon, tone: "bg-danger-soft text-danger-soft-foreground" }
    : { Icon: PlusIcon, tone: "bg-success-soft text-success-soft-foreground" };
}

function GrantRow({ grant, now }: { grant: Grant; now: Date | number }) {
  const { Icon, tone } = grantLook(grant);
  return (
    <li className="flex items-start gap-3 border-separator-tertiary/50 border-b px-4 py-3 last:border-b-0">
      <span
        aria-hidden
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full",
          tone,
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* The amount shares the first line, so the reason below gets the
            full width on a phone. */}
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-pretty text-muted-foreground text-sm [overflow-wrap:anywhere]">
            {grant.kind === "signup" ? (
              <span className="font-medium text-foreground">
                Sign-up credits
              </span>
            ) : (
              <>
                {grant.amountMicros < 0 ? "Removed by" : "Added by"}{" "}
                <span className="font-medium text-foreground">
                  {grant.createdByEmail ?? "a deleted admin"}
                </span>
              </>
            )}
          </p>
          <span
            className={cn(
              "shrink-0 whitespace-nowrap font-medium text-sm tabular-nums",
              grant.amountMicros < 0
                ? "text-danger-soft-foreground"
                : "text-foreground",
            )}
          >
            {signed(grant.amountMicros)}
            <span className="sr-only"> credits</span>
          </span>
        </div>
        {grant.note ? (
          <p className="whitespace-pre-line text-pretty text-foreground text-sm [overflow-wrap:anywhere]">
            {grant.note}
          </p>
        ) : null}
        <time
          dateTime={new Date(grant.createdAt).toISOString()}
          title={formatDateTime(grant.createdAt)}
          className="text-muted-foreground text-xs"
        >
          {formatRelative(grant.createdAt, now)}
        </time>
      </div>
    </li>
  );
}

const AMOUNT_PATTERN = /^\d{1,7}$/;
const REASON_MAX = 500;

/** Whole credits from 1 to the bound ("1,000" allowed), else null. */
function parseAmount(text: string): number | null {
  const typed = text.trim().replaceAll(",", "");
  if (!AMOUNT_PATTERN.test(typed)) {
    return null;
  }
  const value = Number(typed);
  return value > 0 && value <= MAX_CREDIT_ADJUSTMENT_CREDITS ? value : null;
}

function AdjustDialog({
  open,
  onOpenChange,
  who,
  email,
  remainingMicros,
  onAdjust,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  who: string;
  email: string;
  remainingMicros: number;
  onAdjust: (credits: number, reason: string) => Promise<string | null>;
}) {
  const id = useId();
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDirection("add");
      setAmount("");
      setReason("");
      setError(null);
    }
  }
  const credits = parseAmount(amount);
  const delta = credits === null ? null : credits * MICRO_CREDITS_PER_CREDIT;
  const amountText = delta === null ? null : creditsLabel(delta);
  const effect =
    delta === null
      ? null
      : adjustEffect(direction, delta, who, remainingMicros);
  const amountInvalid = error !== null && credits === null ? true : undefined;
  const reasonInvalid =
    error !== null && credits !== null && reason.trim() === ""
      ? true
      : undefined;

  function close(next: boolean) {
    if (!pending) {
      onOpenChange(next);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (credits === null) {
      setError(
        `Enter whole credits from 1 to ${MAX_CREDIT_ADJUSTMENT_CREDITS.toLocaleString("en-US")}.`,
      );
      return;
    }
    if (reason.trim() === "") {
      setError("Give a reason (only admins see it).");
      return;
    }
    setPending(true);
    setError(null);
    const failure = await onAdjust(
      direction === "add" ? credits : -credits,
      reason.trim(),
    );
    setPending(false);
    if (failure) {
      setError(failure);
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[460px]">
        <form onSubmit={submit} className="contents" noValidate>
          <DialogHeader>
            <DialogIcon>
              <CoinsIcon />
            </DialogIcon>
            <DialogTitle className="[overflow-wrap:anywhere]">
              Adjust credits for {who}
            </DialogTitle>
            <DialogDescription className="[overflow-wrap:anywhere]">
              {email} · {formatCredits(remainingMicros)} remaining
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="flex flex-col gap-5">
            <ToggleGroup
              aria-label="Add or remove"
              value={[direction]}
              onValueChange={(values: unknown[]) => {
                if (values.includes("remove")) {
                  setDirection("remove");
                } else if (values.includes("add")) {
                  setDirection("add");
                }
              }}
              spacing={1}
              variant="outline"
              className="w-full *:grow"
            >
              <ToggleGroupItem value="add">
                <PlusIcon aria-hidden />
                Add
              </ToggleGroupItem>
              <ToggleGroupItem value="remove">
                <MinusIcon aria-hidden />
                Remove
              </ToggleGroupItem>
            </ToggleGroup>
            <Field data-invalid={amountInvalid}>
              <FieldLabel htmlFor={`${id}-amount`}>Amount</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id={`${id}-amount`}
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  placeholder="100"
                  value={amount}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    setError(null);
                  }}
                  aria-invalid={amountInvalid}
                  className="tabular-nums"
                />
                <InputGroupAddon align="inline-end">credits</InputGroupAddon>
              </InputGroup>
              <FieldDescription>
                Whole credits, at most{" "}
                {MAX_CREDIT_ADJUSTMENT_CREDITS.toLocaleString("en-US")} at a
                time. 1 credit is $0.01.
              </FieldDescription>
            </Field>
            <Field data-invalid={reasonInvalid}>
              <FieldLabel htmlFor={`${id}-reason`}>Reason</FieldLabel>
              <Textarea
                id={`${id}-reason`}
                required
                maxLength={REASON_MAX}
                rows={3}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
                placeholder="e.g. Refund for the outage on Dec 12"
                aria-invalid={reasonInvalid}
              />
              <FieldDescription>
                Only admins see it, here and in the audit log.{" "}
                <span className="tabular-nums">
                  {reason.length}/{REASON_MAX}
                </span>
              </FieldDescription>
            </Field>
            <p
              aria-live="polite"
              className="min-h-10 text-pretty text-foreground text-sm"
              data-testid="admin-credit-effect"
            >
              {effect}
            </p>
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
            <Button
              type="submit"
              variant={direction === "remove" ? "destructive" : "default"}
              disabled={pending}
            >
              {pending ? <Spinner /> : null}
              {direction === "add" ? "Add" : "Remove"}
              {amountText ? ` ${amountText}` : " credits"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
