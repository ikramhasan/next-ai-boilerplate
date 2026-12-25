import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Client } from "pg";
import { addCookies } from "./admin-helpers.mts";
import {
  type AdminSession,
  ChatClient,
  database,
  grantAdmin,
  type Session,
  signIn,
  signInAdmin,
  waitForIdle,
} from "./chat-helpers.mts";

/*
 * The admin area does not reveal that it exists. Against the production
 * build: for everyone who may not enter it, every kind of request to
 * `/admin/*` (a page load, an RSC request, a prefetch, a segment prefetch,
 * a server-action POST) gets byte for byte the response an unknown URL
 * gets, status and headers included; no page they can open references a
 * chunk with admin code in it; and admin server actions refuse a POST
 * without the app's own Origin.
 */

test.setTimeout(120_000);

let db: Client;

test.beforeAll(async () => {
  db = await database();
});

test.afterAll(async () => {
  await db.end();
});

/**
 * A real server action id from this build, by its exported name. Read from
 * the standalone server the suite runs against (`pnpm start`), which CI ships
 * to its end-to-end jobs without the rest of `.next`.
 */
function actionId(name: string): string {
  const manifest = JSON.parse(
    readFileSync(
      ".next/standalone/.next/server/server-reference-manifest.json",
      "utf8",
    ),
  ) as { node: Record<string, { exportedName?: string }> };
  const id = Object.entries(manifest.node).find(
    ([, entry]) => entry.exportedName === name,
  )?.[0];
  if (!id) {
    throw new Error(`no server action ${name} in the build`);
  }
  return id;
}

type Probe = {
  label: string;
  method?: "GET" | "POST";
  query?: string;
  headers?: Record<string, string>;
  body?: string;
};

function probes(baseURL: string): Probe[] {
  const action = (id: string): Probe => ({
    label: `server action ${id.slice(0, 8)}`,
    method: "POST",
    headers: {
      "next-action": id,
      "content-type": "text/plain;charset=UTF-8",
      accept: "text/x-component",
      origin: baseURL,
    },
    body: JSON.stringify([{ userId: crypto.randomUUID(), reason: "x" }]),
  });
  return [
    { label: "page" },
    { label: "page with a query", query: "?q=x" },
    { label: "RSC", query: "?_rsc=1a2b3", headers: { RSC: "1" } },
    {
      label: "prefetch",
      query: "?_rsc=1a2b3",
      headers: { RSC: "1", "Next-Router-Prefetch": "1" },
    },
    {
      label: "segment prefetch",
      query: "?_rsc=1a2b3",
      headers: {
        RSC: "1",
        "Next-Router-Prefetch": "1",
        "Next-Router-Segment-Prefetch": "/_tree",
      },
    },
    action(actionId("banUser")),
    action(actionId("confirmPassword")),
  ];
}

async function send(
  baseURL: string,
  path: string,
  probe: Probe,
  cookie?: string,
) {
  const response = await fetch(`${baseURL}${path}${probe.query ?? ""}`, {
    method: probe.method ?? "GET",
    headers: { ...probe.headers, ...(cookie ? { cookie } : {}) },
    body: probe.body,
    redirect: "manual",
  });
  const headers = [...response.headers]
    .filter(([name]) => name !== "date")
    .sort(([a], [b]) => a.localeCompare(b));
  return { status: response.status, headers, body: await response.text() };
}

/** `/admin/...` answers exactly like an unknown URL, for every probe. */
async function expectHidden(baseURL: string, cookie?: string) {
  const unknown = `/x${crypto.randomUUID().slice(0, 8)}`;
  for (const suffix of [
    "",
    "/users",
    "/settings",
    "/feedback",
    `/users/${crypto.randomUUID()}`,
    `/users/${crypto.randomUUID()}/chats`,
    `/users/${crypto.randomUUID()}/chats/${crypto.randomUUID()}`,
  ]) {
    for (const probe of probes(baseURL)) {
      // Each action probe logs a "failed to find server action" line on
      // the server (for the unknown URL just the same): two paths suffice.
      if (
        probe.method === "POST" &&
        (suffix.startsWith("/users") || suffix === "/feedback")
      ) {
        continue;
      }
      const label = `${probe.label} /admin${suffix}`;
      const admin = await send(baseURL, `/admin${suffix}`, probe, cookie);
      const missing = await send(baseURL, `${unknown}${suffix}`, probe, cookie);
      expect(admin, label).toEqual(missing);
      if (!probe.method) {
        expect(admin.status, label).toBe(404);
      }
    }
  }
}

test("everyone who may not enter gets the ordinary 404 for /admin/*", async ({
  baseURL,
}) => {
  const base = baseURL ?? "";
  // Anonymous: no redirect to sign-in, no hint.
  await expectHidden(base);

  const normal = await signIn(db, base, "hidden-user");
  await expectHidden(base, normal.cookie);

  // A granted admin whose email is no longer verified.
  const unverified = await signIn(db, base, "hidden-unverified");
  await grantAdmin(unverified.email);
  await db.query(`update "user" set email_verified = false where id = $1`, [
    unverified.userId,
  ]);
  await expectHidden(base, unverified.cookie);

  // A banned admin whose session survived (a ban deletes it; this is the
  // proxy's own check).
  const banned = await signInAdmin(db, base, "hidden-banned");
  await db.query(
    "insert into user_ban (user_id, reason, banned_by) values ($1, 'e2e', $1)",
    [banned.userId],
  );
  await expectHidden(base, banned.cookie);
});

test("admins, and grantees without two-factor, get through", async ({
  baseURL,
}) => {
  const base = baseURL ?? "";
  const admin = await signInAdmin(db, base, "hidden-admin");
  const page = await send(
    base,
    "/admin/users",
    { label: "page" },
    admin.cookie,
  );
  expect(page.status).toBe(200);
  expect(page.body).toContain('aria-label="Admin"');
  const grantee = await signIn(db, base, "hidden-no2fa");
  await grantAdmin(grantee.email);
  const notice = await send(base, "/admin", { label: "page" }, grantee.cookie);
  expect(notice.status).toBe(200);
  expect(notice.body).toContain("admin-needs-two-factor");
});

/** The value of the action's result line in an RSC response. */
function actionResult(text: string): unknown {
  for (const line of text.split("\n")) {
    const match = /^1:(.*)$/.exec(line);
    if (match?.[1]) {
      return JSON.parse(match[1]);
    }
  }
  return null;
}

test("admin actions refuse a POST without the app's Origin", async ({
  baseURL,
}) => {
  const base = baseURL ?? "";
  const admin = await signInAdmin(db, base, "hidden-origin");
  const post = (headers: Record<string, string>) =>
    fetch(`${base}/admin/settings`, {
      method: "POST",
      headers: {
        "next-action": actionId("setChatEnabled"),
        "content-type": "text/plain;charset=UTF-8",
        accept: "text/x-component",
        cookie: admin.cookie,
        ...headers,
      },
      body: JSON.stringify([{ enabled: true }]),
    });
  const notFound = { ok: false, status: 404, error: "Not found." };
  // Next.js runs these (no Origin; a forwarded host that matches it)...
  const foreign: Record<string, string>[] = [
    {},
    { origin: "http://evil.example", "x-forwarded-host": "evil.example" },
  ];
  for (const headers of foreign) {
    const response = await post(headers);
    expect(response.status, JSON.stringify(headers)).toBe(200);
    expect(actionResult(await response.text())).toEqual(notFound);
  }
  // ...and from the app itself the action is reached (it asks for the
  // password: a new session is not a password confirmation).
  const own = await post({ origin: base });
  expect(actionResult(await own.text())).toMatchObject({
    ok: false,
    code: "reauthenticate",
  });
});

/**
 * Strings that exist only in the admin area's client code and messages
 * (`src/i18n/messages/<locale>/admin.json`; the suite browses in English).
 */
const ADMIN_MARKERS = [
  "Admin changes need your password",
  "Pause chat for everyone?",
  "Close sign-ups?",
  "Lift the ban on",
  // A user's chat list and the read-only chat view.
  "started a chat, or deleted every one",
  "Opening it was recorded in the audit log",
  // The feedback list.
  "From an account that no longer exists",
];

/** What a browser received: scripts by URL, pages' HTML by path. */
type Received = { scripts: Set<string>; documents: Map<string, string> };

/**
 * Every script the page loaded or references, by URL, and the page's own
 * HTML (its inline RSC payload carries the messages the page may show).
 * Pages with the Turnstile widget never go quiet, so those (and links that
 * may send a visitor to sign in) wait for `load` only.
 */
async function scriptsOf(page: Page, received: Received, path: string) {
  const response = await page.goto(path, {
    waitUntil:
      path.startsWith("/sign-") || path.startsWith("/share/")
        ? "load"
        : "networkidle",
  });
  // A signed-out visitor of a share is sent on to sign-in, and a response
  // body is gone once the page navigates away: fetch that document again,
  // with the same cookies.
  received.documents.set(
    path,
    path.startsWith("/share/")
      ? await (await page.context().request.get(path)).text()
      : ((await response?.text()) ?? ""),
  );
  if (path.startsWith("/share/")) {
    // The share streams into the frame, and a signed-out visitor without
    // access is then sent on to sign-in: wait for the page it ends on, or
    // the next `goto` would race that redirect.
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  }
  for (const match of (await page.content()).matchAll(
    /\/_next\/static\/[^"'\\\s]+?\.js/g,
  )) {
    received.scripts.add(new URL(match[0], page.url()).href);
  }
}

async function adminCodeIn(received: Received) {
  const found: string[] = [];
  const sources: [string, string][] = [...received.documents];
  for (const url of received.scripts) {
    sources.push([url, await (await fetch(url)).text()]);
  }
  for (const [source, text] of sources) {
    for (const marker of ADMIN_MARKERS) {
      if (text.includes(marker)) {
        found.push(`${marker} in ${source}`);
      }
    }
  }
  return found;
}

async function visit(
  browser: import("@playwright/test").Browser,
  session: Session | AdminSession | null,
  paths: string[],
): Promise<Received> {
  const context = await browser.newContext();
  if (session) {
    await addCookies(context, session);
  }
  const page = await context.newPage();
  const received: Received = { scripts: new Set(), documents: new Map() };
  page.on("response", (response) => {
    if (response.request().resourceType() === "script") {
      received.scripts.add(response.url());
    }
  });
  for (const path of paths) {
    await scriptsOf(page, received, path);
  }
  if (session && !("totpSecret" in session)) {
    // The account menu, where admins find their links.
    await page.goto("/");
    await page.getByRole("button", { name: /^Account: / }).click();
    await expect(
      page.getByRole("menuitem", { name: "Settings" }),
    ).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  await context.close();
  return received;
}

test("no page a non-admin can open references admin code", async ({
  browser,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const user = await signIn(db, base, "hidden-chunks");
  // A chat of theirs, publicly shared: the shared page renders the
  // conversation (its message components) for anyone, and the admin's
  // view of it has something to render.
  const chatId = crypto.randomUUID();
  await new ChatClient(user).send(chatId, "Hello");
  await waitForIdle(db, chatId);
  const { rows } = await db.query<{ id: string }>(
    `insert into chat_share (chat_id, user_id, leaf_message_id, is_public)
     select $1, $2, id, true from message
     where chat_id = $1 and role = 'assistant' order by created_at desc limit 1
     returning id`,
    [chatId, user.userId],
  );
  const shared = `/share/${rows[0]?.id}`;
  const pages = [
    shared,
    `/share/${crypto.randomUUID()}`,
    "/",
    `/chat/${crypto.randomUUID()}`,
    "/settings",
    "/settings/security",
    "/admin",
    "/admin/users",
    `/admin/users/${user.userId}`,
    `/admin/users/${user.userId}/chats`,
    `/admin/users/${user.userId}/chats/${chatId}`,
    "/admin/settings",
    "/admin/feedback",
    `/admin/feedback?user=${user.userId}`,
    "/admin/reports",
    "/shared",
    "/shared/by-me",
  ];
  const asUser = await visit(browser, user, pages);
  expect(asUser.scripts.size).toBeGreaterThan(5);
  expect(await adminCodeIn(asUser)).toEqual([]);
  const anonymous = await visit(browser, null, [
    shared,
    `/share/${crypto.randomUUID()}`,
    "/sign-in",
    "/sign-up",
    "/admin",
    "/admin/settings",
  ]);
  expect(await adminCodeIn(anonymous)).toEqual([]);

  // The markers are real: an admin's pages do load them.
  const admin = await signInAdmin(db, base, "hidden-chunks-admin");
  const asAdmin = await visit(browser, admin, [
    "/admin/settings",
    "/admin/feedback",
    `/admin/users/${user.userId}`,
    `/admin/users/${user.userId}/chats`,
    `/admin/users/${user.userId}/chats/${chatId}`,
  ]);
  const found = await adminCodeIn(asAdmin);
  for (const marker of ADMIN_MARKERS) {
    expect(
      found.some((entry) => entry.startsWith(marker)),
      marker,
    ).toBe(true);
  }
});
