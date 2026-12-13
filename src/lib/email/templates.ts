import { siteConfig } from "@/config/site";

/*
 * Transactional email bodies, each with an HTML and a plain-text part.
 * Templates take already-built absolute URLs (see `src/lib/auth/links.ts`,
 * which builds them from BETTER_AUTH_URL, never from a request's Host) and
 * escape every user-controlled value.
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

/** Names are user input: keep them short and on one line in emails. */
function displayName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim();
  return clean.length > 60 ? `${clean.slice(0, 59)}…` : clean;
}

function layout(options: {
  preheader: string;
  heading: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footnote: string;
}): string {
  const { preheader, heading, paragraphs, action, footnote } = options;
  const button = action
    ? `<tr><td style="padding:8px 0 24px">
        <a href="${escapeHtml(action.url)}" style="display:inline-block;background:#006fee;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;line-height:20px;padding:10px 18px;border-radius:999px">${escapeHtml(action.label)}</a>
      </td></tr>
      <tr><td style="padding:0 0 24px;font-size:12px;line-height:18px;color:#71717a">
        Or paste this link into your browser:<br>
        <a href="${escapeHtml(action.url)}" style="color:#006fee;word-break:break-all">${escapeHtml(action.url)}</a>
      </td></tr>`
    : "";
  return `<!doctype html>
<html lang="en">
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

export function verifyEmailTemplate(input: {
  name: string;
  url: string;
  expiresInMinutes: number;
}): EmailContent {
  const name = displayName(input.name);
  const subject = `Confirm your email for ${siteConfig.name}`;
  const footnote =
    "If you did not create an account, you can ignore this email. No account will be activated.";
  return {
    subject,
    html: layout({
      preheader: "Confirm your email address to finish signing up.",
      heading: "Confirm your email",
      paragraphs: [
        `Hi ${escapeHtml(name)}, confirm this is your email address to finish creating your account.`,
        `The link expires in ${input.expiresInMinutes} minutes.`,
      ],
      action: { label: "Confirm email", url: input.url },
      footnote,
    }),
    text: [
      `Hi ${name},`,
      "",
      "Confirm this is your email address to finish creating your account:",
      input.url,
      "",
      `The link expires in ${input.expiresInMinutes} minutes.`,
      "",
      footnote,
    ].join("\n"),
  };
}

export function resetPasswordTemplate(input: {
  name: string;
  url: string;
  expiresInMinutes: number;
}): EmailContent {
  const name = displayName(input.name);
  const subject = `Reset your ${siteConfig.name} password`;
  const footnote =
    "If you did not ask to reset your password, ignore this email. Your password stays the same.";
  return {
    subject,
    html: layout({
      preheader: "Choose a new password for your account.",
      heading: "Reset your password",
      paragraphs: [
        `Hi ${escapeHtml(name)}, someone asked to reset the password for your account. Choose a new one with the button below.`,
        `The link works once and expires in ${input.expiresInMinutes} minutes. Resetting signs you out everywhere.`,
      ],
      action: { label: "Choose a new password", url: input.url },
      footnote,
    }),
    text: [
      `Hi ${name},`,
      "",
      "Someone asked to reset the password for your account. Choose a new one here:",
      input.url,
      "",
      `The link works once and expires in ${input.expiresInMinutes} minutes. Resetting signs you out everywhere.`,
      "",
      footnote,
    ].join("\n"),
  };
}

export function passwordChangedTemplate(input: {
  name: string;
  /** How it changed, for the wording. */
  reason: "changed" | "reset";
  /** Already formatted, e.g. "14 Dec 2026, 09:30 UTC". */
  when: string;
  /** Absolute URL of the forgot-password page. */
  recoverUrl: string;
}): EmailContent {
  const name = displayName(input.name);
  const verb = input.reason === "reset" ? "reset" : "changed";
  const subject = `Your ${siteConfig.name} password was ${verb}`;
  const footnote =
    "You are receiving this because it is a security notice about your account.";
  return {
    subject,
    html: layout({
      preheader: `Your password was ${verb} on ${input.when}.`,
      heading: `Your password was ${verb}`,
      paragraphs: [
        `Hi ${escapeHtml(name)}, the password for your account was ${verb} on ${escapeHtml(input.when)}. Your other devices were signed out.`,
        "If this was you, there is nothing else to do. If it was not, reset your password now and review your two-factor settings.",
      ],
      action: { label: "Reset password", url: input.recoverUrl },
      footnote,
    }),
    text: [
      `Hi ${name},`,
      "",
      `The password for your account was ${verb} on ${input.when}. Your other devices were signed out.`,
      "",
      "If this was you, there is nothing else to do. If it was not, reset your password now:",
      input.recoverUrl,
      "",
      footnote,
    ].join("\n"),
  };
}

/** The chat's `sendNoteToSelf` tool: a note the user asked Claude to send. */
export function noteToSelfTemplate(input: {
  subject: string;
  body: string;
}): EmailContent {
  const subject = input.subject.replace(/\s+/g, " ").trim().slice(0, 120);
  const footnote = `You asked the assistant in ${siteConfig.name} to send you this note and approved it.`;
  return {
    subject,
    html: layout({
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
