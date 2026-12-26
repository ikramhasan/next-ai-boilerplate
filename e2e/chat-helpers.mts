import { execFile } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { type ConsoleMessage, expect, type Page } from "@playwright/test";
import { readUIMessageStream, type UIMessageChunk } from "ai";
import { Client } from "pg";
import type { ChatUIMessage } from "../src/lib/ai/chat/types";
import { MAX_CONCURRENT_RUNS_PER_USER } from "../src/lib/ai/limits.ts";

/*
 * HTTP helpers for the chat end-to-end tests: a signed-in user (sign-up,
 * email confirmation through Mailpit, sign-in), the chat routes with a
 * streaming reader that can cut a response anywhere, and a database
 * client for checking what was stored.
 */

const MAILPIT = "http://127.0.0.1:54333/api/v1";
export const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

/*
 * Cloudflare's Turnstile script checks on its widget every 900 ms until it
 * is solved, posting to the widget's frame for Cloudflare's origin. A frame
 * that takes longer than that to load is still an empty page of ours, so
 * Chrome logs this error, from Cloudflare's script, whenever their frame is
 * slow (a loaded machine). Nothing on our side sends it or can prevent it.
 */
const TURNSTILE_FRAME_NOT_LOADED =
  "Failed to execute 'postMessage' on 'DOMWindow': The target origin provided ('https://challenges.cloudflare.com') does not match the recipient window's origin";

/** Whether a console message is that error, from Cloudflare's script. */
export function turnstileFrameNotLoaded(message: ConsoleMessage): boolean {
  return (
    message.location().url.startsWith("https://challenges.cloudflare.com/") &&
    message.text().startsWith(TURNSTILE_FRAME_NOT_LOADED)
  );
}

/**
 * Wait until the open menu has finished its opening animation. A click
 * while it still moves can land on the item next to the target; in the
 * account menu that is a submenu trigger, whose submenu then opens and
 * makes the rest of the menu unclickable.
 */
export async function menuSettled(page: Page) {
  const menu = page.getByRole("menu").last();
  await expect(menu).toBeVisible();
  await menu.evaluate((element) =>
    Promise.all(
      element
        .getAnimations({ subtree: true })
        .map((animation) => animation.finished.catch(() => undefined)),
    ),
  );
}

export async function database(): Promise<Client> {
  if (existsSync(".env.local")) {
    process.loadEnvFile(".env.local");
  }
  // The app's env module is the one place that reads the environment.
  const { env } = await import("../src/env.ts");
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  return client;
}

export interface Session {
  baseURL: string;
  cookie: string;
  userId: string;
  email: string;
  password: string;
}

function cookieJar() {
  const jar = new Map<string, string>();
  return {
    store(response: Response) {
      for (const line of response.headers.getSetCookie()) {
        const [pair = ""] = line.split(";");
        const index = pair.indexOf("=");
        const value = pair.slice(index + 1);
        if (value) {
          jar.set(pair.slice(0, index), value);
        } else {
          jar.delete(pair.slice(0, index));
        }
      }
    },
    header: () => [...jar].map(([key, value]) => `${key}=${value}`).join("; "),
  };
}

export async function confirmationLink(email: string): Promise<string> {
  for (let attempt = 0; attempt < 80; attempt++) {
    const search = await fetch(
      `${MAILPIT}/search?query=${encodeURIComponent(`to:"${email}"`)}`,
    );
    const { messages } = (await search.json()) as {
      messages: { ID: string }[];
    };
    const first = messages[0];
    if (first) {
      const detail = (await (
        await fetch(`${MAILPIT}/message/${first.ID}`)
      ).json()) as { Text: string };
      const link = detail.Text.match(
        /https?:\/\/\S+\/api\/auth\/verify-email\S+/,
      )?.[0];
      if (link) {
        return link;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`No confirmation email to ${email}`);
}

/**
 * A new user, confirmed and signed in. Sign-up and sign-in are rate limited
 * per IP, and every test here signs up its own user from one IP, so their
 * counters are reset first (the chat's own per-user limits are kept).
 */
export async function signIn(
  db: Client,
  baseURL: string,
  label = "chat",
): Promise<Session> {
  const { email, password, jar } = await signUp(db, baseURL, label);
  const signInResponse = await fetch(`${baseURL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: baseURL,
      "x-captcha-response": CAPTCHA,
      cookie: jar.header(),
    },
    body: JSON.stringify({ email, password }),
  });
  jar.store(signInResponse);
  if (!signInResponse.ok) {
    throw new Error(`sign-in ${signInResponse.status}`);
  }
  const session = (await (
    await fetch(`${baseURL}/api/auth/get-session`, {
      headers: { cookie: jar.header() },
    })
  ).json()) as { user: { id: string } };
  return {
    baseURL,
    cookie: jar.header(),
    userId: session.user.id,
    email,
    password,
  };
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

/** `pnpm admin:grant <email>`: the CLI, exactly as an operator runs it. */
export async function grantAdmin(email: string): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, [
    "scripts/admin.mts",
    "grant",
    email,
  ]);
  return stdout;
}

export interface AdminSession extends Session {
  password: string;
  /** The account's TOTP secret (base32), for signing in again. */
  totpSecret: string;
}

/**
 * A full admin: a new confirmed user, signed in, two-step verification
 * enrolled through the auth API, then granted by the CLI. Unless
 * `unlocked: false`, the session has also passed the admin passkey check
 * (written to the database as `src/lib/auth/admin-verification.ts` leaves
 * it; `admin-passkey.spec.ts` runs the real check in a browser).
 */
export async function signInAdmin(
  db: Client,
  baseURL: string,
  label = "admin",
  { unlocked = true }: { unlocked?: boolean } = {},
): Promise<AdminSession> {
  const { email, password, jar } = await signUp(db, baseURL, label);
  const post = async (path: string, body: unknown, extra = {}) => {
    const response = await fetch(`${baseURL}/api/auth${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseURL,
        cookie: jar.header(),
        ...extra,
      },
      body: JSON.stringify(body),
    });
    jar.store(response);
    if (!response.ok) {
      throw new Error(`${path} ${response.status} ${await response.text()}`);
    }
    return response.json() as Promise<Record<string, unknown>>;
  };
  await post(
    "/sign-in/email",
    { email, password },
    { "x-captcha-response": CAPTCHA },
  );
  const { totpURI } = await post("/two-factor/enable", { password });
  const totpSecret = new URL(String(totpURI)).searchParams.get("secret") ?? "";
  await post("/two-factor/verify-totp", { code: totp(totpSecret) });
  await grantAdmin(email);
  const session = (await (
    await fetch(`${baseURL}/api/auth/get-session`, {
      headers: { cookie: jar.header() },
    })
  ).json()) as { user: { id: string }; session: { id: string } };
  const proof = unlocked
    ? await unlockAdminSession(db, session.user.id, session.session.id)
    : null;
  return {
    baseURL,
    cookie: [jar.header(), proof].filter(Boolean).join("; "),
    userId: session.user.id,
    email,
    password,
    totpSecret,
  };
}

/**
 * Stands in for the admin passkey check on one session: a stored passkey
 * (a key that never signs anything here) and the session's check, now.
 * Returns the cookie the browser that passed it holds (`admin-proof.ts`).
 */
async function unlockAdminSession(
  db: Client,
  userId: string,
  sessionId: string,
): Promise<string> {
  await db.query(
    `insert into passkey (name, public_key, user_id, credential_id, counter, device_type, backed_up, transports)
     select 'e2e', $2, $1, $3, 0, 'singleDevice', false, 'internal'
     where not exists (select 1 from passkey where user_id = $1)`,
    [
      userId,
      randomBytes(77).toString("base64"),
      randomBytes(16).toString("base64url"),
    ],
  );
  const at = new Date();
  await db.query(
    `insert into admin_verification (session_id, user_id, verified_at)
     values ($1, $2, $3)
     on conflict (session_id) do update set verified_at = $3`,
    [sessionId, userId, at],
  );
  const { env } = await import("../src/env.ts");
  const proof = createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`admin-proof:verified:${sessionId}:${at.getTime()}`)
    .digest("base64url");
  return `app.admin_verified=${proof}`;
}

/** A new, confirmed user (not signed in); its email and password. */
/**
 * Clears the counters that signing in and up share between tests: every
 * test comes from one address. Never another test's own limits (exports,
 * invitations, actions): tests run side by side on one database, and a
 * counter cleared under a test that is filling it fails that test.
 */
export async function resetSignInLimits(db: Client) {
  await db.query(
    "delete from rate_limit where key not like 'app:%' or key like 'app:email:%'",
  );
}

export async function signUp(db: Client, baseURL: string, label = "chat") {
  await resetSignInLimits(db);
  const email = `e2e-${label}-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = `e2e ${crypto.randomUUID()} pass`;
  const jar = cookieJar();
  const form = new FormData();
  form.set("name", "Chat Tester");
  form.set("email", email);
  form.set("password", password);
  form.set("captcha", CAPTCHA);
  const signUp = await fetch(`${baseURL}/api/sign-up`, {
    method: "POST",
    body: form,
    headers: { origin: baseURL },
  });
  if (!signUp.ok) {
    throw new Error(`sign-up ${signUp.status} ${await signUp.text()}`);
  }
  const link = (await confirmationLink(email)).replace(
    /^https?:\/\/[^/]+/,
    baseURL,
  );
  jar.store(
    await fetch(link, { redirect: "manual", headers: { origin: baseURL } }),
  );
  return { email, password, jar };
}

export interface StreamResult {
  status: number;
  headers: Headers;
  chunks: UIMessageChunk[];
  /** The stream ended with `finish` (not cut). */
  finished: boolean;
  /** The JSON body of a refused request. */
  body?: unknown;
}

/**
 * Read a UI message stream. With `cutAfter`, stop after that many chunks
 * and drop the connection, like a closed tab or a lost network.
 */
async function readStream(
  response: Response,
  {
    cutAfter,
    onChunk,
  }: {
    cutAfter?: number;
    onChunk?: (chunk: UIMessageChunk, index: number) => void;
  } = {},
): Promise<StreamResult> {
  const result: StreamResult = {
    status: response.status,
    headers: response.headers,
    chunks: [],
    finished: false,
  };
  if (!response.ok || response.status === 204 || !response.body) {
    result.body = response.status === 204 ? null : await response.json();
    return result;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return result;
    }
    const events = splitEvents(buffer + value);
    buffer = events.rest;
    for (const chunk of events.chunks) {
      result.chunks.push(chunk);
      onChunk?.(chunk, result.chunks.length);
      result.finished ||= chunk.type === "finish";
      if (cutAfter !== undefined && result.chunks.length >= cutAfter) {
        await reader.cancel();
        return result;
      }
    }
  }
}

/** Complete server-sent events in `buffer`, and what is left over. */
function splitEvents(buffer: string): {
  chunks: UIMessageChunk[];
  rest: string;
} {
  const events = buffer.split("\n\n");
  const rest = events.pop() ?? "";
  const chunks = events
    .map((event) => event.replace(/^data: /, ""))
    .filter((data) => data !== "" && data !== "[DONE]")
    .map((data) => JSON.parse(data) as UIMessageChunk);
  return { chunks, rest };
}

/**
 * `fn` for every item, at most as many at once as one user may have turns
 * running (`MAX_CONCURRENT_RUNS_PER_USER`): more would be refused with
 * `concurrency-limit`. Each call must wait for its turn to end.
 */
export async function forEachTurn<T>(
  items: readonly T[],
  fn: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      await fn(item);
    }
  };
  await Promise.all(
    Array.from({ length: MAX_CONCURRENT_RUNS_PER_USER }, () => worker()),
  );
}

export function userMessage(text: string, extraParts: unknown[] = []) {
  return {
    id: crypto.randomUUID(),
    role: "user" as const,
    parts: [{ type: "text", text }, ...extraParts],
  };
}

export class ChatClient {
  readonly session: Session;

  constructor(session: Session) {
    this.session = session;
  }

  private headers(extra: Record<string, string> = {}) {
    return {
      origin: this.session.baseURL,
      cookie: this.session.cookie,
      ...extra,
    };
  }

  async post(
    body: Record<string, unknown>,
    options: Parameters<typeof readStream>[1] = {},
  ): Promise<StreamResult> {
    const response = await fetch(`${this.session.baseURL}/api/chat`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    });
    return readStream(response, options);
  }

  send(
    chatId: string,
    text: string,
    options: Parameters<typeof readStream>[1] = {},
  ) {
    return this.post(
      { id: chatId, trigger: "submit-message", message: userMessage(text) },
      options,
    );
  }

  async reconnect(
    chatId: string,
    { runId, startIndex = 0 }: { runId?: string; startIndex?: number } = {},
  ): Promise<StreamResult> {
    const path = runId
      ? `/api/chat/${chatId}/runs/${runId}/stream`
      : `/api/chat/${chatId}/stream`;
    const response = await fetch(
      `${this.session.baseURL}${path}?startIndex=${startIndex}`,
      { headers: this.headers() },
    );
    return readStream(response);
  }

  async stop(chatId: string): Promise<{ status: number; body: unknown }> {
    const response = await fetch(
      `${this.session.baseURL}/api/chat/${chatId}/stop`,
      {
        method: "POST",
        headers: this.headers(),
      },
    );
    return { status: response.status, body: await response.json() };
  }

  async upload(bytes: Uint8Array<ArrayBuffer>, filename: string) {
    const response = await fetch(`${this.session.baseURL}/api/attachments`, {
      method: "POST",
      headers: this.headers({
        "content-length": String(bytes.byteLength),
        "x-filename": encodeURIComponent(filename),
      }),
      body: bytes,
    });
    if (response.status !== 201) {
      throw new Error(`upload ${response.status} ${await response.text()}`);
    }
    return (await response.json()) as {
      id: string;
      url: string;
      mediaType: string;
      filename: string;
      size: number;
    };
  }
}

/** The message a client builds from these chunks (what `useChat` does). */
export async function assemble(
  chunks: readonly UIMessageChunk[],
  continueFrom?: ChatUIMessage,
): Promise<ChatUIMessage | undefined> {
  const stream = new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
  let message: ChatUIMessage | undefined;
  for await (const next of readUIMessageStream<ChatUIMessage>({
    stream,
    message: continueFrom ? structuredClone(continueFrom) : undefined,
  })) {
    message = next;
  }
  return message;
}

/** Wait until the chat has no active run and its runs have ended. */
export async function waitForIdle(
  db: Client,
  chatId: string,
  timeoutMs = 90_000,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await db.query<{ busy: boolean }>(
      `select (c.active_run_id is not null
               or exists (select 1 from run r where r.chat_id = c.id and r.status = 'running')) as busy
       from chat c where c.id = $1`,
      [chatId],
    );
    if (rows[0] && !rows[0].busy) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Chat ${chatId} still busy`);
}

export interface StoredMessage {
  id: string;
  role: string;
  status: string;
  parent_id: string | null;
  run_id: string | null;
  parts: ChatUIMessage["parts"];
  metadata: ChatUIMessage["metadata"];
}

export async function storedMessage(
  db: Client,
  id: string,
): Promise<StoredMessage> {
  const { rows } = await db.query<StoredMessage>(
    "select * from message where id = $1",
    [id],
  );
  const row = rows[0];
  if (!row) {
    throw new Error(`No message ${id}`);
  }
  return row;
}

/** JSON round trip: what the database gives back for a value. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function textOf(
  message: { parts: readonly unknown[] } | undefined,
): string {
  return (message?.parts ?? [])
    .map((part) => {
      const typed = part as { type: string; text?: string };
      return typed.type === "text" ? (typed.text ?? "") : "";
    })
    .join("");
}
