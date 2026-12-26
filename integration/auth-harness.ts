import { createHmac } from "node:crypto";
import { inArray, like, type SQL, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { user } from "@/db/schema/auth";
import { modelCall, toolCharge } from "@/db/schema/chat";
import { connectionMeter } from "@/db/schema/connection";
import { env } from "@/env";
import { givenCookies } from "./next-headers-mock";

/*
 * Drives the real auth HTTP entry points in-process: the Better Auth route
 * (with its allowlist and IP handling), our sign-up and avatar routes, and
 * server code that reads `next/headers`. Emails are read from Mailpit's API.
 */

export const BASE = new URL(env.BETTER_AUTH_URL).origin;
const EMAIL_DOMAIN = "itest.example.com";
const MAILPIT = "http://127.0.0.1:54333/api/v1";

/** Cloudflare's test keys accept this token. */
export const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

export function uniqueEmail(label: string) {
  return `itest-${label}-${crypto.randomUUID().slice(0, 8)}@${EMAIL_DOMAIN}`;
}

/** A long random passphrase no breach list contains. */
export function strongPassword() {
  return `Itest ${crypto.randomUUID()} pass`;
}

/** One browser: a cookie jar plus the headers a browser would send. */
export class Browser {
  readonly cookies = new Map<string, string>();
  constructor(readonly extraHeaders: Record<string, string> = {}) {}

  headers(init: Record<string, string> = {}): Headers {
    const headers = new Headers({
      origin: BASE,
      "user-agent": "integration-test",
      ...this.extraHeaders,
      ...init,
    });
    if (this.cookies.size > 0) {
      headers.set(
        "cookie",
        [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
      );
    }
    return headers;
  }

  store(response: Response) {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(";");
      const index = pair?.indexOf("=") ?? -1;
      if (!pair || index < 0) {
        continue;
      }
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attributes.some((attribute) =>
        /^\s*max-age=0\s*$/i.test(attribute),
      );
      if (expired || value === "") {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
    return response;
  }

  hasSession() {
    return [...this.cookies.keys()].some((name) =>
      name.endsWith("session_token"),
    );
  }

  /** The session row's token (the cookie holds it signed: `token.sig`). */
  sessionToken(): string {
    const [, value = ""] =
      [...this.cookies].find(([name]) => name.endsWith("session_token")) ?? [];
    return decodeURIComponent(value).split(".")[0] ?? "";
  }
}

const authRoute = () => import("@/app/api/auth/[...all]/route");

/** Call `/api/auth/<path>` through our route handler. */
export async function authFetch(
  browser: Browser,
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const method =
    options.method ?? (options.body === undefined ? "GET" : "POST");
  const headers = browser.headers(options.headers);
  // What a server action gave this session (`next-headers-mock.ts`).
  const given = givenCookies(headers);
  if (given) {
    headers.set("cookie", `${headers.get("cookie")}; ${given}`);
  }
  const body =
    method === "POST" ? JSON.stringify(options.body ?? {}) : undefined;
  if (body !== undefined) {
    // What a browser sends; the route refuses bodies of unknown size.
    headers.set("content-type", "application/json");
    headers.set("content-length", String(Buffer.byteLength(body)));
  }
  const request = new Request(`${BASE}/api/auth${path}`, {
    method,
    headers,
    body,
  });
  const route = await authRoute();
  const response = await (method === "POST" ? route.POST : route.GET)(request);
  return browser.store(response);
}

/** Sign up through `/api/sign-up` (multipart, optional photo). */
export async function signUp(
  browser: Browser,
  fields: {
    name: string;
    email: string;
    password: string;
    photo?: Blob;
    captcha?: string;
  },
): Promise<Response> {
  const form = new FormData();
  form.set("name", fields.name);
  form.set("email", fields.email);
  form.set("password", fields.password);
  form.set("captcha", fields.captcha ?? CAPTCHA);
  if (fields.photo) {
    form.set("photo", fields.photo, "photo.png");
  }
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  const headers = browser.headers({
    "content-type": encoded.headers.get("content-type") ?? "",
    "content-length": String(body.byteLength),
  });
  const { POST } = await import("@/app/api/sign-up/route");
  return POST(
    new Request(`${BASE}/api/sign-up`, { method: "POST", headers, body }),
  );
}

type MailpitSummary = { ID: string; Subject: string; Created: string };

/** The newest email to `to` whose subject matches, waiting for it. */
export async function waitForEmail(
  to: string,
  subject: RegExp,
  { after = 0, timeout = 10_000 } = {},
): Promise<{ text: string; html: string; subject: string }> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const response = await fetch(
      `${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await response.json()) as {
      messages: MailpitSummary[];
    };
    const match = messages.find(
      (message) =>
        subject.test(message.Subject) &&
        new Date(message.Created).getTime() >= after,
    );
    if (match) {
      const detail = (await (
        await fetch(`${MAILPIT}/message/${match.ID}`)
      ).json()) as { Text: string; HTML: string; Subject: string };
      return { text: detail.Text, html: detail.HTML, subject: detail.Subject };
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`No email to ${to} matching ${subject}`);
}

export async function countEmails(to: string): Promise<number> {
  const response = await fetch(
    `${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`,
  );
  return ((await response.json()) as { messages: unknown[] }).messages.length;
}

export function linkFrom(text: string, path: string): URL {
  const match = text.match(new RegExp(`https?://\\S*${path}\\S*`));
  if (!match) {
    throw new Error(`No ${path} link in email`);
  }
  return new URL(match[0]);
}

/** Sign up, confirm the email, and sign in. Returns the signed-in browser. */
export async function createVerifiedUser(label: string) {
  const browser = new Browser();
  const email = uniqueEmail(label);
  const password = strongPassword();
  const name = `Test ${label}`;
  const signed = await signUp(browser, { name, email, password });
  if (!signed.ok) {
    throw new Error(`sign-up failed: ${signed.status} ${await signed.text()}`);
  }
  const mail = await waitForEmail(email, /Confirm your email/);
  const link = linkFrom(mail.text, "/api/auth/verify-email");
  await authFetch(
    browser,
    `${link.pathname.replace("/api/auth", "")}${link.search}`,
  );
  const signIn = await authFetch(browser, "/sign-in/email", {
    body: { email, password },
    headers: { "x-captcha-response": CAPTCHA },
  });
  if (!signIn.ok) {
    throw new Error(`sign-in failed: ${signIn.status} ${await signIn.text()}`);
  }
  const session = (await (await authFetch(browser, "/get-session")).json()) as {
    user: { id: string };
    session: { id: string; token: string };
  };
  return { browser, email, password, name, id: session.user.id, session };
}

export async function clearRateLimits() {
  await db.execute(sql`delete from rate_limit`);
}

export async function deleteTestUsers() {
  // Model calls outlive their user (user_id set null); remove the test's.
  await db.execute(
    sql`delete from model_call where user_id in (select id from "user" where email like ${`%@${EMAIL_DOMAIN}`})`,
  );
  await deleteUsersQuietly(like(user.email, `%@${EMAIL_DOMAIN}`));
}

/**
 * Delete users without leaving revenue history: a deletion archives what
 * an account contributed to the admin revenue figures (a trigger on
 * `user`), and test accounts are not history. The archive rows this
 * transaction made carry its time (`now()`), so only they go.
 */
async function deleteUsersQuietly(where: SQL) {
  await db.transaction(async (tx) => {
    await tx.delete(user).where(where);
    await tx.execute(
      sql`delete from revenue_archive_account where deleted_at = now()`,
    );
  });
}

/**
 * Delete test users and their model calls (which a user's deletion keeps,
 * with `user_id` null, and which would otherwise pile up in the shared
 * database's spend figures).
 */
export async function deleteUsersAndCalls(ids: string[]) {
  if (ids.length === 0) {
    return;
  }
  await db.delete(modelCall).where(inArray(modelCall.userId, ids));
  await db.delete(toolCharge).where(inArray(toolCharge.userId, ids));
  await db.delete(connectionMeter).where(inArray(connectionMeter.userId, ids));
  await deleteUsersQuietly(inArray(user.id, ids));
}

/** RFC 6238 TOTP (SHA-1, 6 digits, 30 s) for a base32 secret. */
export function totp(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] = Number.parseInt(bits.slice(index * 8, index * 8 + 8), 2);
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac("sha1", bytes).update(counter).digest();
  const offset = (hmac.at(-1) ?? 0) & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, "0");
}
