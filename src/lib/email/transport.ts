import "server-only";
import { createTransport, type Transporter } from "nodemailer";
import { env } from "@/env";

/*
 * Outgoing mail over SMTP only: Mailpit locally, Resend's SMTP relay in
 * production. Port 465 is implicit TLS; any other port must upgrade with
 * STARTTLS, except to a loopback host (Mailpit speaks plain SMTP).
 */

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

function createMailer(): Transporter {
  const secure = env.SMTP_PORT === 465;
  return createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure,
    // Plain SMTP only to a server on this machine (Mailpit, also under the
    // production build that e2e runs); anything remote must use TLS.
    requireTLS: !(secure || LOOPBACK.has(env.SMTP_HOST)),
    auth:
      env.SMTP_USER && env.SMTP_PASSWORD
        ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
        : undefined,
    // Fail fast instead of holding a request (or a background task) open.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
}

const globalForMailer = globalThis as typeof globalThis & {
  __appMailer?: Transporter;
};

export const mailer: Transporter =
  globalForMailer.__appMailer ?? createMailer();
globalForMailer.__appMailer = mailer;
