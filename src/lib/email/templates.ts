import { siteConfig } from "@/config/site";
import { intlLocale, type Locale } from "@/i18n/config";
import { getServerTranslator } from "@/i18n/server";
import { type DeviceName, deviceLabel } from "@/lib/auth/device-name";
import { formatCredits } from "@/lib/credits/format";
import { firstNameOf } from "@/lib/referrals/names";

/*
 * Transactional email bodies, each with an HTML and a plain-text part.
 * Templates take already-built absolute URLs (see `src/lib/auth/links.ts`,
 * which builds them from BETTER_AUTH_URL, never from a request's Host) and
 * escape every user-controlled value.
 *
 * Each email is written in one `locale`: the recipient's (`emailLocale` in
 * `src/lib/auth/notices.ts`). The text lives in `email.json`.
 */

export type EmailContent = {
  subject: string;
  html: string;
  text: string;
};

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

type EmailTranslator = ReturnType<typeof getServerTranslator<"email">>;

/**
 * A name in a greeting: the first one, or none when it could pass for a link.
 * Anyone can sign up with someone else's address and any name, and our emails
 * must not deliver what they typed there as a message.
 */
function displayName(name: string, t: EmailTranslator): string {
  return firstNameOf(name) || t("nameless");
}

function layout(options: {
  locale: Locale;
  t: EmailTranslator;
  preheader: string;
  heading: string;
  /** Already escaped HTML. */
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote: string;
}): string {
  const { locale, t, preheader, heading, paragraphs, action, footnote } =
    options;
  const button = action
    ? `<tr><td style="padding:8px 0 24px">
        <a href="${escapeHtml(action.url)}" style="display:inline-block;background:#006fee;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;line-height:20px;padding:10px 18px;border-radius:999px">${escapeHtml(action.label)}</a>
      </td></tr>
      <tr><td style="padding:0 0 24px;font-size:12px;line-height:18px;color:#71717a">
        ${escapeHtml(t("layout.pasteLink"))}<br>
        <a href="${escapeHtml(action.url)}" style="color:#006fee;word-break:break-all">${escapeHtml(action.url)}</a>
      </td></tr>`
    : "";
  return `<!doctype html>
<html lang="${escapeHtml(locale)}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b">
<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:32px 16px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border-radius:24px;padding:32px">
<tr><td style="padding:0 0 24px;font-size:14px;font-weight:600;color:#18181b">${escapeHtml(siteConfig.name)}</td></tr>
<tr><td style="padding:0 0 12px;font-size:20px;line-height:28px;font-weight:600">${escapeHtml(heading)}</td></tr>
${paragraphs.map((p) => `<tr><td style="padding:0 0 16px;font-size:14px;line-height:22px;color:#3f3f46">${p}</td></tr>`).join("\n")}
${button}
<tr><td style="padding:16px 0 0;border-top:1px solid #e4e4e7;font-size:12px;line-height:18px;color:#71717a">${escapeHtml(footnote)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

const appName = siteConfig.name;

export function verifyEmailTemplate(input: {
  locale: Locale;
  name: string;
  url: string;
  expiresInMinutes: number;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const minutes = input.expiresInMinutes;
  const footnote = t("verifyEmail.footnote");
  return {
    subject: t("verifyEmail.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("verifyEmail.preheader"),
      heading: t("verifyEmail.heading"),
      paragraphs: [
        escapeHtml(t("verifyEmail.intro", { name })),
        escapeHtml(t("verifyEmail.expiry", { minutes })),
      ],
      action: { label: t("verifyEmail.action"), url: input.url },
      footnote,
    }),
    text: [
      t("greeting", { name }),
      "",
      t("verifyEmail.introText"),
      input.url,
      "",
      t("verifyEmail.expiry", { minutes }),
      "",
      footnote,
    ].join("\n"),
  };
}

export function resetPasswordTemplate(input: {
  locale: Locale;
  name: string;
  url: string;
  expiresInMinutes: number;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const minutes = input.expiresInMinutes;
  const footnote = t("resetPassword.footnote");
  return {
    subject: t("resetPassword.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("resetPassword.preheader"),
      heading: t("resetPassword.heading"),
      paragraphs: [
        escapeHtml(t("resetPassword.intro", { name })),
        escapeHtml(t("resetPassword.expiry", { minutes })),
      ],
      action: { label: t("resetPassword.action"), url: input.url },
      footnote,
    }),
    text: [
      t("greeting", { name }),
      "",
      t("resetPassword.introText"),
      input.url,
      "",
      t("resetPassword.expiry", { minutes }),
      "",
      footnote,
    ].join("\n"),
  };
}

const whenFormats = new Map<Locale, Intl.DateTimeFormat>();

/** "Dec 14, 2026, 9:30 AM UTC", in the email's language. */
function formatWhen(date: Date, locale: Locale, t: EmailTranslator): string {
  let format = whenFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(intlLocale(locale), {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    });
    whenFormats.set(locale, format);
  }
  return t("passwordChanged.when", { date: format.format(date) });
}

export function passwordChangedTemplate(input: {
  locale: Locale;
  name: string;
  /** How it changed, for the wording. */
  reason: "changed" | "reset";
  /** When it changed (shown in UTC). */
  changedAt: Date;
  /** Absolute URL of the forgot-password page. */
  recoverUrl: string;
}): EmailContent {
  const { locale, reason } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const when = formatWhen(input.changedAt, locale, t);
  const footnote = t("passwordChanged.footnote");
  return {
    subject: t("passwordChanged.subject", { appName, reason }),
    html: layout({
      locale,
      t,
      preheader: t("passwordChanged.preheader", { reason, when }),
      heading: t("passwordChanged.heading", { reason }),
      paragraphs: [
        escapeHtml(t("passwordChanged.intro", { name, reason, when })),
        escapeHtml(t("passwordChanged.advice")),
      ],
      action: { label: t("passwordChanged.action"), url: input.recoverUrl },
      footnote,
    }),
    text: [
      t("greeting", { name }),
      "",
      t("passwordChanged.introText", { reason, when }),
      "",
      t("passwordChanged.adviceText"),
      input.recoverUrl,
      "",
      footnote,
    ].join("\n"),
  };
}

/** Devices one email names; the rest are counted. */
const MAX_LISTED_DEVICES = 10;

/**
 * The account was opened on a new device (`src/lib/auth/sign-in-devices.ts`).
 * No name: see `sendAlert` there. The link only leads to a page that asks.
 */
export function newSignInTemplate(input: {
  locale: Locale;
  devices: (DeviceName & { at: Date })[];
  url: string;
}): EmailContent {
  const { locale, devices, url } = input;
  const t = getServerTranslator(locale, "email");
  const tDevice = getServerTranslator(locale, "settings.sessions");
  const total = devices.length;
  const listed = devices.slice(0, MAX_LISTED_DEVICES).map((device) => ({
    label: deviceLabel(device, tDevice),
    when: formatWhen(device.at, locale, t),
  }));
  const more = total - listed.length;
  const intro = t("newSignIn.intro", { count: total });
  const advice = t("newSignIn.advice", { count: total });
  const footnote = t("newSignIn.footnote");
  return {
    subject: t("newSignIn.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: listed.map(({ label }) => label).join(", "),
      heading: t("newSignIn.heading"),
      paragraphs: [
        escapeHtml(intro),
        ...listed.map(
          ({ label, when }) =>
            `<strong style="color:#18181b">${escapeHtml(label)}</strong><br>${escapeHtml(when)}`,
        ),
        ...(more > 0 ? [escapeHtml(t("newSignIn.more", { count: more }))] : []),
        escapeHtml(advice),
      ],
      action: { label: t("newSignIn.action"), url },
      footnote,
    }),
    text: [
      intro,
      "",
      ...listed.map(({ label, when }) => `${label}, ${when}`),
      ...(more > 0 ? [t("newSignIn.more", { count: more })] : []),
      "",
      advice,
      url,
      "",
      footnote,
    ].join("\n"),
  };
}

/** A one-time code, large and spaced, for typing it in. Digits only. */
function codeBlock(code: string): string {
  return `<span style="display:inline-block;font-size:28px;line-height:36px;font-weight:600;letter-spacing:6px;color:#18181b;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">${escapeHtml(code)}</span>`;
}

/**
 * A code of an email change (`src/lib/auth/email-change.ts`): first to the
 * account's current address, then to the new one. No link: the code is
 * typed into the session that asked.
 */
export function emailChangeCodeTemplate(input: {
  locale: Locale;
  name: string;
  code: string;
  /** Which address this goes to. */
  stage: "current" | "new";
  newEmail: string;
  expiresInMinutes: number;
}): EmailContent {
  const { locale, code, stage } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const minutes = input.expiresInMinutes;
  const current = stage === "current";
  const intro = current
    ? t("emailChangeCode.introCurrent", { name, newEmail: input.newEmail })
    : // Goes to an address not yet proven to be the account's: no name
      // (free text, someone else's words in our email), and a warning not
      // to read the code out to anyone.
      t("emailChangeCode.introNew", { appName });
  const footnote = current
    ? t("emailChangeCode.footnoteCurrent")
    : t("emailChangeCode.footnoteNew");
  return {
    subject: current
      ? t("emailChangeCode.subjectCurrent", { appName })
      : t("emailChangeCode.subjectNew", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("emailChangeCode.preheader", { appName }),
      heading: current
        ? t("emailChangeCode.headingCurrent")
        : t("emailChangeCode.headingNew"),
      paragraphs: [
        escapeHtml(intro),
        codeBlock(code),
        escapeHtml(t("emailChangeCode.expiry", { minutes })),
      ],
      footnote,
    }),
    text: [
      intro,
      "",
      code,
      "",
      t("emailChangeCode.expiry", { minutes }),
      "",
      footnote,
    ].join("\n"),
  };
}

/**
 * To an address someone asked to move another account to, which has an
 * account already: no code, and nothing changes. The requester sees the
 * same screen as for a free address.
 */
export function emailInUseTemplate(input: { locale: Locale }): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const footnote = t("emailInUse.footnote");
  return {
    subject: t("emailInUse.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("emailInUse.preheader"),
      heading: t("emailInUse.heading"),
      paragraphs: [escapeHtml(t("emailInUse.intro"))],
      footnote,
    }),
    text: [t("emailInUse.intro"), "", footnote].join("\n"),
  };
}

/** Someone invites a friend (`src/lib/referrals/invites.ts`). */
export function referralInviteTemplate(input: {
  locale: Locale;
  inviterName: string;
  creditMicros: number;
  /** The inviter's link. */
  url: string;
}): EmailContent {
  const { locale, creditMicros, url } = input;
  const t = getServerTranslator(locale, "email");
  const name = firstNameOf(input.inviterName) || t("referralInvite.friend");
  const body =
    creditMicros > 0
      ? t("referralInvite.offer", {
          appName,
          amount: formatCredits(creditMicros, locale),
        })
      : t("referralInvite.body", { appName });
  const footnote = t("referralInvite.footnote");
  return {
    subject: t("referralInvite.subject", { name, appName }),
    html: layout({
      locale,
      t,
      preheader: body,
      heading: t("referralInvite.heading", { name }),
      paragraphs: [escapeHtml(body)],
      action: { label: t("referralInvite.action"), url },
      footnote,
    }),
    text: [
      t("referralInvite.heading", { name }),
      "",
      body,
      "",
      url,
      "",
      footnote,
    ].join("\n"),
  };
}

/** The inviter's credits arrived (`src/lib/referrals/due.ts`). */
export function referralRewardTemplate(input: {
  locale: Locale;
  name: string;
  inviteeName: string;
  creditMicros: number;
  /** The referrals page. */
  url: string;
}): EmailContent {
  const { locale, url } = input;
  const t = getServerTranslator(locale, "email");
  const amount = formatCredits(input.creditMicros, locale);
  const body = t("referralReward.body", {
    name: displayName(input.name, t),
    invitee: firstNameOf(input.inviteeName) || t("referralReward.friend"),
    amount,
  });
  const footnote = t("referralReward.footnote", { appName });
  return {
    subject: t("referralReward.subject", { amount }),
    html: layout({
      locale,
      t,
      preheader: body,
      heading: t("referralReward.subject", { amount }),
      paragraphs: [escapeHtml(body)],
      action: { label: t("referralReward.action"), url },
      footnote,
    }),
    text: [body, "", url, "", footnote].join("\n"),
  };
}

/** To the owner of a mailbox someone tried to sign up with again. */
export function accountExistsTemplate(input: {
  locale: Locale;
  name: string;
  email: string;
  url: string;
}): EmailContent {
  const { locale, email, url } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const footnote = t("accountExists.footnote");
  return {
    subject: t("accountExists.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("accountExists.heading"),
      heading: t("accountExists.heading"),
      paragraphs: [escapeHtml(t("accountExists.intro", { name, email }))],
      action: { label: t("accountExists.action"), url },
      footnote,
    }),
    text: [
      t("accountExists.intro", { name, email }),
      "",
      url,
      "",
      footnote,
    ].join("\n"),
  };
}

/** "Your email was changed", to the old address. Fire and forget. */
export function emailChangedTemplate(input: {
  locale: Locale;
  name: string;
  newEmail: string;
  changedAt: Date;
}): EmailContent {
  const { locale, newEmail } = input;
  const t = getServerTranslator(locale, "email");
  const name = displayName(input.name, t);
  const when = formatWhen(input.changedAt, locale, t);
  const footnote = t("passwordChanged.footnote");
  return {
    subject: t("emailChanged.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: t("emailChanged.preheader", { when }),
      heading: t("emailChanged.heading"),
      paragraphs: [
        escapeHtml(t("emailChanged.intro", { name, newEmail, when })),
        escapeHtml(t("emailChanged.advice")),
      ],
      footnote,
    }),
    text: [
      t("greeting", { name }),
      "",
      t("emailChanged.introText", { newEmail, when }),
      "",
      t("emailChanged.advice"),
      "",
      footnote,
    ].join("\n"),
  };
}

/**
 * The chat's `sendNoteToSelf` tool: a note the user asked Claude to send.
 * The subject and body are the user's own; only the footnote is ours.
 */
export function noteToSelfTemplate(input: {
  subject: string;
  body: string;
  /** The recipient's language (the account's). */
  locale: Locale;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const subject = input.subject.replace(/\s+/g, " ").trim().slice(0, 120);
  const footnote = t("noteToSelf.footnote", { appName });
  return {
    subject,
    html: layout({
      locale,
      t,
      preheader: input.body.slice(0, 90),
      heading: subject,
      paragraphs: input.body
        .split(/\n{2,}/)
        .map((paragraph) => escapeHtml(paragraph).replace(/\n/g, "<br>")),
      footnote,
    }),
    text: [input.body, "", footnote].join("\n"),
  };
}

/**
 * Someone shared a chat with this address (`src/lib/sharing/`). Access is
 * by address, so the email says to sign in (or create an account) with
 * this one; forwarding it gives nobody else access.
 */
export function chatSharedTemplate(input: {
  /** The owner's display name. */
  sharerName: string;
  /** Absolute share link (`shareUrl`). */
  url: string;
  /** The recipient's language (`inviteToShare` decides it). */
  locale: Locale;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  // Goes to any address the sharer types: nothing in it is theirs to write,
  // so no chat title and no more of their name than a first name.
  const name = firstNameOf(input.sharerName) || t("chatShared.someone");
  const shared = t("chatShared.shared", { name });
  const howTo = t("chatShared.howTo", { appName });
  const footnote = t("chatShared.footnote");
  return {
    subject: t("chatShared.subject", { name }),
    html: layout({
      locale,
      t,
      preheader: shared,
      heading: t("chatShared.heading"),
      paragraphs: [escapeHtml(shared), escapeHtml(howTo)],
      action: { label: t("chatShared.action"), url: input.url },
      footnote,
    }),
    text: [shared, "", howTo, input.url, "", footnote].join("\n"),
  };
}

/**
 * An admin took down the link of the recipient's own chat
 * (`src/lib/sharing/notices.ts`). It does not say that anyone reported it.
 */
export function shareRemovedTemplate(input: {
  /** Null for an untitled chat. */
  chatTitle: string | null;
  /** Links of chats branched off it were closed too. */
  withBranches: boolean;
  locale: Locale;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const link = input.chatTitle
    ? t("shareRemoved.titled", { title: displayTitle(input.chatTitle) })
    : t("shareRemoved.untitled");
  const removed = input.withBranches
    ? `${link} ${t("shareRemoved.branches")}`
    : link;
  const kept = t("shareRemoved.kept");
  const footnote = t("shareRemoved.footnote");
  return {
    subject: t("shareRemoved.subject"),
    html: layout({
      locale,
      t,
      preheader: removed,
      heading: t("shareRemoved.heading"),
      paragraphs: [escapeHtml(removed), escapeHtml(kept)],
      footnote,
    }),
    text: [removed, "", kept, "", footnote].join("\n"),
  };
}

/** Chat titles are user input too: one line, at most 80 characters. */
function displayTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length > 80 ? `${clean.slice(0, 79)}…` : clean;
}

/**
 * A waitlist invitation (`src/lib/admin/mutations.ts`). The link only
 * fills in the sign-up form; the account must be created with this
 * address (an invitation is for the address, not for whoever holds the
 * link).
 */
export function waitlistInviteTemplate(input: {
  /** Absolute sign-up link (`invitationUrl`). */
  url: string;
  /** The language the address joined in. */
  locale: Locale;
}): EmailContent {
  const { locale } = input;
  const t = getServerTranslator(locale, "email");
  const body = t("waitlistInvite.body", { appName });
  const footnote = t("waitlistInvite.footnote");
  return {
    subject: t("waitlistInvite.subject", { appName }),
    html: layout({
      locale,
      t,
      preheader: body,
      heading: t("waitlistInvite.heading"),
      paragraphs: [escapeHtml(body)],
      action: { label: t("waitlistInvite.action"), url: input.url },
      footnote,
    }),
    text: [body, "", input.url, "", footnote].join("\n"),
  };
}
