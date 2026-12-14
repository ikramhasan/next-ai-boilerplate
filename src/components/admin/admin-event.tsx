import { cn } from "cn";
import {
  BanIcon,
  CircleCheckIcon,
  CoinsIcon,
  GaugeIcon,
  GiftIcon,
  LogOutIcon,
  MessageSquareIcon,
  PercentIcon,
  ScrollTextIcon,
  ShieldMinusIcon,
  ShieldPlusIcon,
  UserPlusIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { formatCost } from "@/lib/ai/pricing/format";
import { formatCredits } from "@/lib/credits/format";
import { formatDateTime, formatMarkup, formatRelative } from "./admin-format";

/*
 * One audit log entry in words: who did what to whom, and the details
 * that matter for it (a ban's reason and end, a cap's or a credit
 * setting's before → after, a switch's new state, a credit change's
 * reason). Details are read defensively: the log is
 * append-only and older rows may lack a field.
 */

/** The fields of an `AdminEventRow` this needs (plain JSON in stories). */
export interface AdminEventView {
  id: string;
  createdAt: Date | string;
  actorUserId: string | null;
  actorLabel: string;
  action: string;
  targetUserId: string | null;
  targetEmail: string | null;
  details: Record<string, unknown> | null;
  ip: string | null;
}

interface ActionInfo {
  label: string;
  icon: typeof BanIcon;
  tone: "danger" | "success" | "warning" | "default" | "accent";
}

const ADMIN_ACTIONS: Record<string, ActionInfo> = {
  "user.ban": { label: "Banned", icon: BanIcon, tone: "danger" },
  "user.unban": { label: "Lifted ban", icon: CircleCheckIcon, tone: "success" },
  "user.revoke_sessions": {
    label: "Signed out",
    icon: LogOutIcon,
    tone: "warning",
  },
  "user.spend_cap": { label: "Spend cap", icon: GaugeIcon, tone: "default" },
  "user.credit_adjust": {
    label: "Credits",
    icon: CoinsIcon,
    tone: "default",
  },
  "settings.signups_enabled": {
    label: "Sign-ups",
    icon: UserPlusIcon,
    tone: "accent",
  },
  "settings.chat_enabled": {
    label: "Chat",
    icon: MessageSquareIcon,
    tone: "accent",
  },
  "settings.credit_markup": {
    label: "Markup",
    icon: PercentIcon,
    tone: "accent",
  },
  "settings.signup_credits": {
    label: "Sign-up credits",
    icon: GiftIcon,
    tone: "accent",
  },
  "admin.grant": {
    label: "Granted admin",
    icon: ShieldPlusIcon,
    tone: "accent",
  },
  "admin.revoke": {
    label: "Revoked admin",
    icon: ShieldMinusIcon,
    tone: "warning",
  },
};

/** The audit filter's action choices, in menu order. */
export const ADMIN_ACTION_CHOICES = Object.entries(ADMIN_ACTIONS).map(
  ([value, info]) => ({ value, label: info.label }),
);

function actionInfo(action: string): ActionInfo {
  return (
    ADMIN_ACTIONS[action] ?? {
      label: action,
      icon: ScrollTextIcon,
      tone: "default",
    }
  );
}

const TONE_CLASS: Record<ActionInfo["tone"], string> = {
  danger: "bg-danger-soft text-danger-soft-foreground",
  success: "bg-success-soft text-success-soft-foreground",
  warning: "bg-warning-soft text-warning-soft-foreground",
  accent: "bg-primary-soft text-primary-soft-foreground",
  default: "bg-default text-default-foreground",
};

export function AdminEventIcon({
  action,
  className,
}: {
  action: string;
  className?: string;
}) {
  const { icon: Icon, tone } = actionInfo(action);
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full",
        TONE_CLASS[tone],
        className,
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function capLabel(value: unknown): string {
  const cap = number(value);
  return cap === null ? "default" : `${formatCost(cap)}/day`;
}

function markupLabel(value: unknown): string {
  const bps = number(value);
  return bps === null ? "default" : formatMarkup(bps);
}

function signupLabel(value: unknown): string {
  const micros = number(value);
  return micros === null ? "default" : `${formatCredits(micros)} credits`;
}

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

function EventTarget({
  event,
  link,
}: {
  event: AdminEventView;
  link: boolean;
}) {
  if (!event.targetEmail) {
    return "a deleted account";
  }
  if (link && event.targetUserId) {
    return (
      <Link
        href={`/admin/users/${event.targetUserId}` as Route}
        // Account pages are heavy and per request: open on click.
        prefetch={false}
        className="rounded-sm font-medium text-foreground underline-offset-2 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:focus-ring"
      >
        {event.targetEmail}
      </Link>
    );
  }
  return (
    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
      {event.targetEmail}
    </span>
  );
}

function CreditEventSentence({
  action,
  details,
  target,
}: {
  action: string;
  details: Record<string, unknown>;
  target: React.ReactNode;
}) {
  if (action === "settings.credit_markup") {
    const bps = number(details.bps);
    return bps === null ? (
      <>reset the credit markup to the default</>
    ) : (
      <>set the credit markup to {formatMarkup(bps)}</>
    );
  }
  if (action === "settings.signup_credits") {
    const micros = number(details.micros);
    return micros === null ? (
      <>reset the sign-up credits to the default</>
    ) : (
      <>set the sign-up credits to {formatCredits(micros)}</>
    );
  }
  const amount = number(details.amountMicros);
  if (amount === null) {
    return <>adjusted the credits of {target}</>;
  }
  const credits = `${formatCredits(Math.abs(amount))} credits`;
  return amount < 0 ? (
    <>
      removed {credits} from {target}
    </>
  ) : (
    <>
      added {credits} for {target}
    </>
  );
}

/** The event as a sentence fragment after the actor: "banned x@y.com". */
export function AdminEventSentence({
  event,
  linkTarget = true,
}: {
  event: AdminEventView;
  /** Link the target to their page (off on that page itself). */
  linkTarget?: boolean;
}) {
  const details = event.details ?? {};
  const target = <EventTarget event={event} link={linkTarget} />;
  switch (event.action) {
    case "user.ban":
      return <>banned {target}</>;
    case "user.unban":
      return <>lifted the ban on {target}</>;
    case "user.revoke_sessions":
      return <>signed {target} out everywhere</>;
    case "user.spend_cap":
      return details.capNanoUsd === null || details.capNanoUsd === undefined ? (
        <>reset the daily spend cap of {target}</>
      ) : (
        <>set the daily spend cap of {target}</>
      );
    case "user.credit_adjust":
    case "settings.credit_markup":
    case "settings.signup_credits":
      return (
        <CreditEventSentence
          action={event.action}
          details={details}
          target={target}
        />
      );
    case "settings.signups_enabled":
      return <>{details.enabled === false ? "closed" : "opened"} sign-ups</>;
    case "settings.chat_enabled":
      return <>{details.enabled === false ? "paused" : "resumed"} chat</>;
    case "admin.grant":
      return <>granted admin access to {target}</>;
    case "admin.revoke":
      return <>revoked admin access from {target}</>;
    default:
      return (
        <>
          {event.action}
          {event.targetEmail ? <> on {target}</> : null}
        </>
      );
  }
}

function sessionsEnded(value: unknown): string[] {
  const revoked = number(value);
  return revoked === null
    ? []
    : [`${plural(revoked, "session", "sessions")} ended`];
}

function switchFacts(
  on: string,
  off: string,
  details: Record<string, unknown>,
) {
  const state = (value: unknown) => (value === false ? off : on);
  return [`${state(details.previous)} → ${state(details.enabled)}`];
}

const FACTS: Record<string, (details: Record<string, unknown>) => string[]> = {
  "user.ban": (details) => {
    const reason = text(details.reason);
    const until = text(details.expiresAt);
    const revoked = number(details.sessionsRevoked);
    return [
      reason ? `Reason: ${reason}` : null,
      until ? `Until ${formatDateTime(until)}` : "Until lifted",
      revoked ? sessionsEnded(revoked)[0] : null,
    ].filter((fact): fact is string => fact !== null && fact !== undefined);
  },
  "user.unban": (details) =>
    details.wasBanned === false ? ["Was not banned"] : [],
  "user.revoke_sessions": (details) => sessionsEnded(details.sessionsRevoked),
  "user.spend_cap": (details) => [
    `${capLabel(details.previousCapNanoUsd)} → ${capLabel(details.capNanoUsd)}`,
  ],
  "user.credit_adjust": (details) => {
    const reason = text(details.reason);
    const remaining = number(details.remainingMicros);
    return [
      reason ? `Reason: ${reason}` : null,
      remaining === null ? null : `${formatCredits(remaining)} left after`,
    ].filter((fact): fact is string => fact !== null);
  },
  "settings.credit_markup": (details) => {
    // In force before and after (the default as it was then), else the
    // stored setting.
    const before = number(details.previousInForceBps);
    const after = number(details.inForceBps);
    return [
      before !== null && after !== null
        ? `${formatMarkup(before)} → ${formatMarkup(after)}`
        : `${markupLabel(details.previousBps)} → ${markupLabel(details.bps)}`,
    ];
  },
  "settings.signup_credits": (details) => {
    const before = number(details.previousInForceMicros);
    const after = number(details.inForceMicros);
    return [
      before !== null && after !== null
        ? `${formatCredits(before)} → ${formatCredits(after)} credits`
        : `${signupLabel(details.previousMicros)} → ${signupLabel(details.micros)}`,
    ];
  },
  "settings.signups_enabled": (details) =>
    switchFacts("Open", "Closed", details),
  "settings.chat_enabled": (details) =>
    switchFacts("Running", "Paused", details),
  "admin.grant": (details) => {
    const by = text(details.grantedBy);
    return by ? [`By ${by}`] : [];
  },
  "admin.revoke": (details) => sessionsEnded(details.sessionsRevoked),
};

/** The details that matter, as short facts (may be empty). */
export function adminEventFacts(event: AdminEventView): string[] {
  return FACTS[event.action]?.(event.details ?? {}) ?? [];
}

/** Who acted: the admin's email at the time, or the CLI. */
export function AdminEventActor({ event }: { event: AdminEventView }) {
  return event.actorUserId === null && event.actorLabel === "cli" ? (
    <span className="font-medium text-foreground">The CLI</span>
  ) : (
    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
      {event.actorLabel}
    </span>
  );
}

/**
 * A compact list of events (the overview, a user's page): icon, sentence,
 * facts, and when. `now` keeps relative times stable between renders.
 */
export function AdminEventList({
  events,
  now,
  linkTargets = true,
  className,
}: {
  events: readonly AdminEventView[];
  now: Date | number;
  linkTargets?: boolean;
  className?: string;
}) {
  return (
    <ol className={cn("flex flex-col", className)}>
      {events.map((event) => {
        const facts = adminEventFacts(event);
        return (
          <li
            key={event.id}
            className="flex gap-3 border-separator-tertiary/50 border-b py-3 first:pt-0 last:border-b-0 last:pb-0"
          >
            <AdminEventIcon action={event.action} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-pretty text-muted-foreground text-sm">
                <AdminEventActor event={event} />{" "}
                <AdminEventSentence event={event} linkTarget={linkTargets} />
              </p>
              {facts.length > 0 ? (
                <p className="text-pretty text-muted-foreground text-xs [overflow-wrap:anywhere]">
                  {facts.join(" · ")}
                </p>
              ) : null}
              <time
                dateTime={new Date(event.createdAt).toISOString()}
                title={formatDateTime(event.createdAt)}
                className="text-muted-foreground text-xs"
              >
                {formatRelative(event.createdAt, now)}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
