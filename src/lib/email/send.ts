import "server-only";
import { env } from "@/env";
import type { EmailContent } from "@/lib/email/templates";
import { mailer } from "@/lib/email/transport";

/** Send one email and wait for the SMTP server to accept it. */
async function sendEmail(to: string, content: EmailContent) {
  await mailer.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject: content.subject,
    html: content.html,
    text: content.text,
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
    console.error(
      "[email] failed to send",
      content.subject,
      error instanceof Error ? error.message : error,
    );
  });
}
