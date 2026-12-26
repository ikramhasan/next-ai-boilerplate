import { localOnly, log } from "@/lib/log";
import "server-only";
import { env } from "@/env";
import type { EmailContent } from "@/lib/email/templates";
import { mailer } from "@/lib/email/transport";

/**
 * Send one email and wait for the SMTP server to accept it. `messageId`
 * (`<unique@domain>`) lets a caller that may send twice (a retried tool
 * step) give both copies one id, so mail clients show one message.
 */
export async function sendEmail(
  to: string,
  content: EmailContent,
  options: { messageId?: string } = {},
) {
  await mailer.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject: content.subject,
    html: content.html,
    text: content.text,
    ...(options.messageId ? { messageId: options.messageId } : {}),
  });
}

/**
 * Send without making the caller wait. Auth flows use this so a response
 * never takes longer because an email went out (which would tell an attacker
 * whether an account exists). Failures are logged, never thrown. The app
 * runs as one long-lived Node server, so the promise outlives the request.
 */
export function queueEmail(to: string, content: EmailContent) {
  sendEmail(to, content).catch((error: unknown) => {
    log.error(
      "[email] failed to send",
      // A subject can name someone.
      localOnly(content.subject),
      localOnly(error instanceof Error ? error.message : String(error)),
    );
  });
}
