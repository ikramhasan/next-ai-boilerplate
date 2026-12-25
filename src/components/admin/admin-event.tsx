import { cn } from "cn";
import {
  AtSignIcon,
  BanIcon,
  CircleCheckIcon,
  CoinsIcon,
  EyeIcon,
  FlagOffIcon,
  GaugeIcon,
  GiftIcon,
  GlobeIcon,
  Link2OffIcon,
  LinkIcon,
  LogOutIcon,
  MegaphoneIcon,
  MegaphoneOffIcon,
  MessageSquareIcon,
  MessagesSquareIcon,
  PercentIcon,
  ScrollTextIcon,
  ShieldMinusIcon,
  ShieldPlusIcon,
  UserPlusIcon,
  UserRoundMinusIcon,
  UserRoundPlusIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { Link } from "@/i18n/navigation";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";

/*
 * One audit log entry in words: who did what to whom, and the details
 * that matter for it (a ban's reason and end, a cap's or a credit
 * setting's before → after, a switch's new state, a credit change's
 * reason), and an admin's reads of a user's chats (linked to the chat
 * while it exists). Details are read defensively: the log is
 * append-only and older rows may lack a field. The words are
 * `admin.events`; the stored action names and details never change.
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
  /** For `chat.view`: the chat while it exists (`withLiveChats`). */
  liveChatId?: string | null;
}

type ActionKey =
  | "chatList"
  | "chatView"
  | "userBan"
  | "userUnban"
  | "userRevokeSessions"
  | "userSpendCap"
  | "userCreditAdjust"
  | "settingsSignupsEnabled"
  | "settingsChatEnabled"
  | "settingsCreditMarkup"
  | "settingsSignupCredits"
  | "announcementPublish"
  | "announcementEnd"
  | "adminGrant"
  | "adminRevoke"
  | "waitlistInvite"
  | "waitlistRemove"
  | "emailDomainSet"
  | "emailDomainRemove"
  | "settingsReferralsEnabled"
  | "settingsReferralTerms"
  | "referralApprove"
  | "referralReject"
  | "giftCreate"
  | "giftEnd"
  | "settingsPublicLinksEnabled"
  | "shareTakeDown"
  | "shareRestore"
  | "shareDismissReports";

interface ActionInfo {
  /** `admin.events.actions.<key>`. */
  key: ActionKey;
  icon: typeof BanIcon;
  tone: "danger" | "success" | "warning" | "default" | "accent";
}

const ADMIN_ACTIONS: Record<string, ActionInfo> = {
  "chat.list": { key: "chatList", icon: MessagesSquareIcon, tone: "default" },
  "chat.view": { key: "chatView", icon: EyeIcon, tone: "default" },
  "user.ban": { key: "userBan", icon: BanIcon, tone: "danger" },
  "user.unban": { key: "userUnban", icon: CircleCheckIcon, tone: "success" },
  "user.revoke_sessions": {
    key: "userRevokeSessions",
    icon: LogOutIcon,
    tone: "warning",
  },
  "user.spend_cap": { key: "userSpendCap", icon: GaugeIcon, tone: "default" },
  "user.credit_adjust": {
    key: "userCreditAdjust",
    icon: CoinsIcon,
    tone: "default",
  },
  "settings.signups_enabled": {
    key: "settingsSignupsEnabled",
    icon: UserPlusIcon,
    tone: "accent",
  },
  "settings.chat_enabled": {
    key: "settingsChatEnabled",
    icon: MessageSquareIcon,
    tone: "accent",
  },
  "settings.credit_markup": {
    key: "settingsCreditMarkup",
    icon: PercentIcon,
    tone: "accent",
  },
  "settings.signup_credits": {
    key: "settingsSignupCredits",
    icon: GiftIcon,
    tone: "accent",
  },
  "announcement.publish": {
    key: "announcementPublish",
    icon: MegaphoneIcon,
    tone: "accent",
  },
  "announcement.end": {
    key: "announcementEnd",
    icon: MegaphoneOffIcon,
    tone: "accent",
  },
  "admin.grant": {
    key: "adminGrant",
    icon: ShieldPlusIcon,
    tone: "accent",
  },
  "admin.revoke": {
    key: "adminRevoke",
    icon: ShieldMinusIcon,
    tone: "warning",
  },
  "waitlist.invite": {
    key: "waitlistInvite",
    icon: UserRoundPlusIcon,
    tone: "success",
  },
  "waitlist.remove": {
    key: "waitlistRemove",
    icon: UserRoundMinusIcon,
    tone: "default",
  },
  "email_domain.set": {
    key: "emailDomainSet",
    icon: AtSignIcon,
    tone: "accent",
  },
  "email_domain.remove": {
    key: "emailDomainRemove",
    icon: AtSignIcon,
    tone: "default",
  },
  "settings.referrals_enabled": {
    key: "settingsReferralsEnabled",
    icon: GiftIcon,
    tone: "accent",
  },
  "settings.referral_terms": {
    key: "settingsReferralTerms",
    icon: GiftIcon,
    tone: "accent",
  },
  "referral.approve": {
    key: "referralApprove",
    icon: GiftIcon,
    tone: "success",
  },
  "referral.reject": {
    key: "referralReject",
    icon: GiftIcon,
    tone: "warning",
  },
  "gift.create": { key: "giftCreate", icon: GiftIcon, tone: "success" },
  "gift.end": { key: "giftEnd", icon: GiftIcon, tone: "default" },
  "settings.public_links_enabled": {
    key: "settingsPublicLinksEnabled",
    icon: GlobeIcon,
    tone: "accent",
  },
  "share.take_down": {
    key: "shareTakeDown",
    icon: Link2OffIcon,
    tone: "danger",
  },
  "share.restore": { key: "shareRestore", icon: LinkIcon, tone: "success" },
  "share.dismiss_reports": {
    key: "shareDismissReports",
    icon: FlagOffIcon,
    tone: "default",
  },
};

/**
 * The audit filter's action choices, in menu order: the stored action and
 * its label's key (`admin.events.actions.<key>`).
 */
export const ADMIN_ACTION_CHOICES = Object.entries(ADMIN_ACTIONS).map(
  ([value, info]) => ({ value, key: info.key }),
);

const UNKNOWN_ACTION = {
  icon: ScrollTextIcon,
  tone: "default",
} as const satisfies Omit<ActionInfo, "key">;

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
  const { icon: Icon, tone } = ADMIN_ACTIONS[action] ?? UNKNOWN_ACTION;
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

/** A stored list of strings (an older row may hold anything). */
function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function number(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type EventsT = ReturnType<typeof useTranslations<"admin.events">>;

/** Who acted: the admin's email at the time, or the CLI. */
function actorName(event: AdminEventView, t: EventsT): string {
  return event.actorUserId === null && event.actorLabel === "cli"
    ? t("cli")
    : event.actorLabel;
}

function Actor({ children }: { children: ReactNode }) {
  return (
    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
      {children}
    </span>
  );
}

function Target({
  event,
  link,
  children,
}: {
  event: AdminEventView;
  link: boolean;
  children: ReactNode;
}) {
  if (!event.targetEmail) {
    // "a deleted account": plain words, nothing to point at.
    return children;
  }
  if (link && event.targetUserId) {
    return (
      <Link
        href={`/admin/users/${event.targetUserId}`}
        // Account pages are heavy and per request: open on click.
        prefetch={false}
        className="rounded-sm font-medium text-foreground underline-offset-2 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:focus-ring"
      >
        {children}
      </Link>
    );
  }
  return (
    <span className="font-medium text-foreground [overflow-wrap:anywhere]">
      {children}
    </span>
  );
}

type SentenceKey = Parameters<EventsT["rich"]>[0] & `sentences.${string}`;

interface Sentence {
  key: SentenceKey;
  values?: Record<string, string>;
}

const INLINE_LINK =
  "rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:focus-ring";

/** "a chat", linked to it while it exists (the link reads it: no prefetch). */
function ViewedChat({
  event,
  children,
}: {
  event: AdminEventView;
  children: ReactNode;
}) {
  if (event.liveChatId && event.targetUserId) {
    return (
      <Link
        href={`/admin/users/${event.targetUserId}/chats/${event.liveChatId}`}
        // Opening it is recorded: never on hover or scroll.
        prefetch={false}
        className={INLINE_LINK}
      >
        {children}
      </Link>
    );
  }
  return children;
}

type Details = Record<string, unknown>;

/** Which sentence each known action reads as, and the values it needs. */
const SENTENCES: Record<
  string,
  (details: Details, format: AdminFormat) => Sentence
> = {
  "user.ban": () => ({ key: "sentences.ban" }),
  "user.unban": () => ({ key: "sentences.unban" }),
  "user.revoke_sessions": () => ({ key: "sentences.revokeSessions" }),
  "user.spend_cap": (details) => ({
    key:
      details.capNanoUsd === null || details.capNanoUsd === undefined
        ? "sentences.spendCapReset"
        : "sentences.spendCapSet",
  }),
  "settings.credit_markup": (details, format) => {
    const bps = number(details.bps);
    return bps === null
      ? { key: "sentences.markupReset" }
      : { key: "sentences.markupSet", values: { markup: format.markup(bps) } };
  },
  "settings.signup_credits": (details, format) => {
    const micros = number(details.micros);
    return micros === null
      ? { key: "sentences.signupCreditsReset" }
      : {
          key: "sentences.signupCreditsSet",
          values: { amount: format.credits(micros) },
        };
  },
  "user.credit_adjust": (details, format) => {
    const amount = number(details.amountMicros);
    if (amount === null) {
      return { key: "sentences.creditsAdjusted" };
    }
    return {
      key: amount < 0 ? "sentences.creditsRemoved" : "sentences.creditsAdded",
      values: { amount: format.credits(Math.abs(amount)) },
    };
  },
  "settings.signups_enabled": (details) => ({
    key:
      details.enabled === false
        ? "sentences.signupsClosed"
        : "sentences.signupsOpened",
  }),
  "settings.chat_enabled": (details) => ({
    key:
      details.enabled === false
        ? "sentences.chatPaused"
        : "sentences.chatResumed",
  }),
  "chat.list": () => ({ key: "sentences.chatList" }),
  "chat.view": () => ({ key: "sentences.chatView" }),
  "announcement.publish": () => ({ key: "sentences.announcementPublished" }),
  "announcement.end": () => ({ key: "sentences.announcementEnded" }),
  "admin.grant": () => ({ key: "sentences.adminGranted" }),
  "admin.revoke": () => ({ key: "sentences.adminRevoked" }),
  "waitlist.invite": (details, format): Sentence => {
    const emails = textList(details.emails);
    const count = number(details.count) ?? emails.length;
    if (count === 1 && emails[0]) {
      return {
        key: "sentences.waitlistInviteOne",
        values: { address: emails[0] },
      };
    }
    return {
      key: "sentences.waitlistInviteMany",
      values: { count: format.count(count) },
    };
  },
  "waitlist.remove": (details) => ({
    key: "sentences.waitlistRemove",
    values: { address: text(details.email) ?? "" },
  }),
  "settings.referrals_enabled": (details) => ({
    key:
      details.enabled === false
        ? "sentences.referralsOff"
        : "sentences.referralsOn",
  }),
  "settings.referral_terms": () => ({ key: "sentences.referralTerms" }),
  "referral.approve": (details, format) => ({
    key: "sentences.referralApproved",
    values: { amount: format.credits(number(details.micros) ?? 0) },
  }),
  "referral.reject": () => ({ key: "sentences.referralRejected" }),
  "gift.create": (details) => ({
    key: "sentences.giftCreated",
    values: { gift: text(details.name) ?? "" },
  }),
  "gift.end": (details) => ({
    key: "sentences.giftEnded",
    values: { gift: text(details.name) ?? "" },
  }),
  "settings.public_links_enabled": (details) => ({
    key:
      details.enabled === false
        ? "sentences.publicLinksOff"
        : "sentences.publicLinksOn",
  }),
  "share.take_down": () => ({ key: "sentences.shareTakenDown" }),
  "share.restore": () => ({ key: "sentences.shareRestored" }),
  "share.dismiss_reports": () => ({ key: "sentences.shareReportsDismissed" }),
  "email_domain.set": (details) => ({
    key:
      details.rule === "allow"
        ? "sentences.emailDomainAllowed"
        : "sentences.emailDomainBlocked",
    values: { domain: text(details.domain) ?? "" },
  }),
  "email_domain.remove": (details) => ({
    key: "sentences.emailDomainRemoved",
    values: { domain: text(details.domain) ?? "" },
  }),
};

function sentenceOf(event: AdminEventView, format: AdminFormat): Sentence {
  const known = SENTENCES[event.action];
  if (known) {
    return known(event.details ?? {}, format);
  }
  // An action this version does not know: its stored name, as is.
  return {
    key: event.targetEmail ? "sentences.otherWithTarget" : "sentences.other",
    values: { action: event.action },
  };
}

/**
 * The event as one sentence: "x@y.com banned a@b.com". The actor and the
 * target are emphasized; the target links to their page.
 */
export function AdminEventSentence({
  event,
  linkTarget = true,
}: {
  event: AdminEventView;
  /** Link the target to their page (off on that page itself). */
  linkTarget?: boolean;
}) {
  const t = useTranslations("admin.events");
  const format = useAdminFormat();
  const { key, values } = sentenceOf(event, format);
  return t.rich(key, {
    name: actorName(event, t),
    email: event.targetEmail ?? t("deletedAccount"),
    ...values,
    actor: (chunks) => <Actor>{chunks}</Actor>,
    target: (chunks) => (
      <Target event={event} link={linkTarget}>
        {chunks}
      </Target>
    ),
    chat: (chunks) => <ViewedChat event={event}>{chunks}</ViewedChat>,
  });
}

/** `before → after`. */
function change(t: EventsT, before: string, after: string): string {
  return t("facts.change", { before, after });
}

type FactsOf = (details: Details, t: EventsT, format: AdminFormat) => string[];

function present(facts: (string | null)[]): string[] {
  return facts.filter((fact): fact is string => fact !== null);
}

function sessionsEnded(value: unknown, t: EventsT): string[] {
  const revoked = number(value);
  return revoked === null ? [] : [t("facts.sessionsEnded", { count: revoked })];
}

/** A stored value, or `default` when the setting was cleared. */
function orDefault(
  value: unknown,
  t: EventsT,
  label: (value: number) => string,
): string {
  const known = number(value);
  return known === null ? t("facts.default") : label(known);
}

function switchFacts(details: Details, t: EventsT, on: string, off: string) {
  const state = (value: unknown) => (value === false ? off : on);
  return [change(t, state(details.previous), state(details.enabled))];
}

function invitedFact(details: Details, t: EventsT): string | null {
  const email = text(details.inviteeEmail);
  return email ? t("facts.invited", { email }) : null;
}

function reportsFact(details: Details, t: EventsT): string[] {
  const reports = number(details.reports);
  const links = textList(details.shareIds).length;
  return present([
    reports ? t("facts.reports", { count: reports }) : null,
    // One is what the sentence says.
    links > 1 ? t("facts.links", { count: links }) : null,
  ]);
}

const FACTS: Record<string, FactsOf> = {
  // The line as published (the default language), and its link.
  "announcement.publish": (details) => {
    const messages = details.messages;
    const line =
      messages && typeof messages === "object"
        ? text((messages as Details)[DEFAULT_LOCALE])
        : null;
    return present([line, text(details.linkUrl)]);
  },
  "user.ban": (details, t, format) => {
    const reason = text(details.reason);
    const until = text(details.expiresAt);
    return present([
      reason ? t("facts.reason", { reason }) : null,
      until
        ? t("facts.until", { date: format.dateTime(until) })
        : t("facts.untilLifted"),
      number(details.sessionsRevoked)
        ? (sessionsEnded(details.sessionsRevoked, t)[0] ?? null)
        : null,
    ]);
  },
  "user.unban": (details, t) =>
    details.wasBanned === false ? [t("facts.wasNotBanned")] : [],
  "user.revoke_sessions": (details, t) =>
    sessionsEnded(details.sessionsRevoked, t),
  "user.spend_cap": (details, t, format) => {
    const cap = (value: number) =>
      t("facts.capPerDay", { cap: format.cost(value) });
    return [
      change(
        t,
        orDefault(details.previousCapNanoUsd, t, cap),
        orDefault(details.capNanoUsd, t, cap),
      ),
    ];
  },
  "user.credit_adjust": (details, t, format) => {
    const reason = text(details.reason);
    const remaining = number(details.remainingMicros);
    return present([
      reason ? t("facts.reason", { reason }) : null,
      remaining === null
        ? null
        : t("facts.leftAfter", { amount: format.credits(remaining) }),
    ]);
  },
  "settings.credit_markup": (details, t, format) => {
    // In force before and after (the default as it was then), else the
    // stored setting.
    const before = number(details.previousInForceBps);
    const after = number(details.inForceBps);
    if (before !== null && after !== null) {
      return [change(t, format.markup(before), format.markup(after))];
    }
    return [
      change(
        t,
        orDefault(details.previousBps, t, format.markup),
        orDefault(details.bps, t, format.markup),
      ),
    ];
  },
  "settings.signup_credits": (details, t, format) => {
    const before = number(details.previousInForceMicros);
    const after = number(details.inForceMicros);
    if (before !== null && after !== null) {
      return [
        t("facts.creditsChange", {
          before: format.credits(before),
          after: format.credits(after),
        }),
      ];
    }
    const credits = (value: number) =>
      t("facts.credits", { amount: format.credits(value) });
    return [
      change(
        t,
        orDefault(details.previousMicros, t, credits),
        orDefault(details.micros, t, credits),
      ),
    ];
  },
  "settings.signups_enabled": (details, t) =>
    switchFacts(details, t, t("facts.open"), t("facts.closed")),
  "settings.chat_enabled": (details, t) =>
    switchFacts(details, t, t("facts.running"), t("facts.paused")),
  "admin.grant": (details, t) => {
    const by = text(details.grantedBy);
    return by ? [t("facts.grantedBy", { by })] : [];
  },
  "admin.revoke": (details, t) => sessionsEnded(details.sessionsRevoked, t),
  "waitlist.invite": (details, t) => {
    const emails = textList(details.emails);
    const resent = number(details.resent) ?? 0;
    return present([
      emails.length > 1 ? emails.join(", ") : null,
      resent > 0 ? t("facts.resent", { count: resent }) : null,
    ]);
  },
  "settings.referrals_enabled": (details, t) =>
    switchFacts(details, t, t("facts.on"), t("facts.off")),
  "settings.referral_terms": (details, t, format) => {
    const before = (details.previous ?? {}) as Details;
    const after = (details.terms ?? {}) as Details;
    const facts = [
      ["referrerRewardMicros", "facts.inviterCredits", format.credits],
      ["inviteeRewardMicros", "facts.invitedCredits", format.credits],
      ["holdDays", "facts.holdDays", format.count],
      ["monthlyCap", "facts.monthlyCap", format.count],
    ] as const;
    return present(
      facts.map(([field, key, show]) => {
        const [from, to] = [number(before[field]), number(after[field])];
        return from === null || to === null || from === to
          ? null
          : t(key, { change: change(t, show(from), show(to)) });
      }),
    );
  },
  "referral.approve": (details, t) => present([invitedFact(details, t)]),
  "referral.reject": (details, t) => present([invitedFact(details, t)]),
  "gift.create": (details, t, format) => {
    const codes = number(details.codes) ?? 1;
    const people = codes * (number(details.usesPerCode) ?? 1);
    const end = text(details.expiresAt);
    return present([
      t("facts.credits", {
        amount: format.credits(number(details.creditMicros) ?? 0),
      }),
      codes > 1
        ? t("facts.giftCodes", { count: codes })
        : t("facts.giftPeople", { count: people }),
      end
        ? t("facts.until", { date: format.date(new Date(end).getTime() - 1) })
        : null,
    ]);
  },
  "gift.end": (details, t, format) =>
    present([
      t("facts.giftUsed", {
        used: format.count(number(details.used) ?? 0),
        total: format.count(number(details.total) ?? 0),
      }),
    ]),
  "settings.public_links_enabled": (details, t) =>
    switchFacts(details, t, t("facts.on"), t("facts.off")),
  "share.take_down": (details, t) => reportsFact(details, t),
  "share.restore": (details, t) => reportsFact(details, t),
  "share.dismiss_reports": (details, t) => reportsFact(details, t),
  "waitlist.remove": (details, t) =>
    details.wasInvited === true ? [t("facts.wasInvited")] : [],
};

function factsOf(
  event: AdminEventView,
  t: EventsT,
  format: AdminFormat,
): string[] {
  if (event.action === "chat.view") {
    // Null (looked up, gone) differs from undefined (not looked up).
    return event.liveChatId === null ? [t("facts.chatDeleted")] : [];
  }
  return FACTS[event.action]?.(event.details ?? {}, t, format) ?? [];
}

/** The details that matter of an event, as short facts (may be empty). */
export function useAdminEventFacts(): (event: AdminEventView) => string[] {
  const t = useTranslations("admin.events");
  const format = useAdminFormat();
  return (event) => factsOf(event, t, format);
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
  const format = useAdminFormat();
  const factsFor = useAdminEventFacts();
  return (
    <ol className={cn("flex flex-col", className)}>
      {events.map((event) => {
        const facts = factsFor(event);
        return (
          <li
            key={event.id}
            className="flex gap-3 border-separator-tertiary/50 border-b py-3 first:pt-0 last:border-b-0 last:pb-0"
          >
            <AdminEventIcon action={event.action} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="text-pretty text-muted-foreground text-sm">
                <AdminEventSentence event={event} linkTarget={linkTargets} />
              </p>
              {facts.length > 0 ? (
                <p className="text-pretty text-muted-foreground text-xs [overflow-wrap:anywhere]">
                  {facts.join(" · ")}
                </p>
              ) : null}
              <time
                dateTime={new Date(event.createdAt).toISOString()}
                title={format.dateTime(event.createdAt)}
                className="text-muted-foreground text-xs"
              >
                {format.relative(event.createdAt, now)}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
