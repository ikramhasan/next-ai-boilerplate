import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import { admin, adminVerification, userBan } from "@/db/schema/admin";
import {
  passkey,
  session as sessionTable,
  user as userTable,
} from "@/db/schema/auth";
import { env } from "@/env";
import { redirectTo } from "@/i18n/navigation";
import {
  cookiesIn,
  currentCookies,
  provenAt,
  type SentCookies,
} from "@/lib/auth/admin-proof";
import {
  type AdminArea,
  adminAreaStatus,
  adminStatus,
  isBanActive,
} from "@/lib/auth/admin-status";
import { getAuth } from "@/lib/auth/auth";
import { withTrustedClientIp } from "@/lib/auth/client-ip";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import {
  ADMIN_VERIFY_PATH,
  adminReturnPath,
  safeRedirectPath,
} from "@/lib/auth/redirect";

/*
 * The session contract. Every page, layout, route handler and server action
 * that needs the signed-in user goes through these helpers.
 *
 * - Sessions are looked up in Postgres on every call (no cookie cache), so a
 *   revoked or expired session stops working on the very next request.
 * - Results are cached per request with React `cache()`: call them as often
 *   as you like within one render or action.
 * - Reading the session is request-time data. With Cache Components, call
 *   these inside a component wrapped in <Suspense> (see
 *   `src/app/[locale]/(app)/layout.tsx`), never at the top of a layout.
 * - Never pass the user (or its id) into a `"use cache"` function as an
 *   authorization decision; resolve the user first, then pass `user.id` into
 *   an unexported cached function that filters by it.
 * - Data the user owns: every query filters by `user.id` from these helpers,
 *   never by an id from the client.
 * - A banned account (an active `user_ban` row) is signed out here, on
 *   every request, whatever its session row says.
 * - Admin power is decided here and nowhere else (AGENTS.md, "Admin"):
 *   `isAdmin` is recomputed from Postgres for every request. Never take a
 *   role from the client, a cookie, a header or a token. The proxy asks
 *   `canEnterAdminArea`, which shares the lookup and the predicate.
 * - The admin area (pages, admin routes, admin actions, `AdminContext`)
 *   also needs a passkey check on this session in the last 15 minutes
 *   (`adminArea`, `admin-status.ts`; the check is written by
 *   `admin-verification.ts`, and counts only in the browser that passed it:
 *   `admin-proof.ts`). `isAdmin` alone is the account's standing
 *   (its own usage figures, credit exemption, the menu's admin link).
 */

/** The signed-in user, as the app sees it. `id` is a UUID string. */
export type SessionUser = {
  id: string;
  name: string;
  email: string;
  /** Our avatar route (`/api/avatar?v=...`) or null. */
  image: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  createdAt: Date;
  /**
   * Admin power for this request: granted by the CLI, email verified, not
   * banned, two-factor on. Decide with this, never with anything the
   * client sent.
   */
  isAdmin: boolean;
  /** Granted, but two-factor is off: no admin power until it is on. */
  adminNeedsTwoFactor: boolean;
};

export type CurrentSession = {
  user: SessionUser;
  /**
   * For an admin (`user.isAdmin`): whether this session may use the admin
   * area now, or what it needs first. Null for everyone else.
   */
  adminArea: AdminArea | null;
  session: {
    id: string;
    createdAt: Date;
    expiresAt: Date;
    reauthenticatedAt: Date | null;
  };
};

/**
 * Request headers for `auth.api.*` calls: the incoming headers with the
 * client-IP header recomputed by us (a client cannot choose it).
 */
export async function authRequestHeaders(): Promise<Headers> {
  return withTrustedClientIp(await headers(), env.TRUST_CLOUDFLARE_PROXY);
}

function toDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  return null;
}

/**
 * The account's admin and ban facts, and this session's admin passkey
 * check, read fresh from Postgres in one statement. Null when the user row
 * is gone.
 */
async function readAccountFacts(userId: string, sessionId: string) {
  const [row] = await db
    .select({
      emailVerified: userTable.emailVerified,
      twoFactorEnabled: userTable.twoFactorEnabled,
      inAdminTable: sql<boolean>`${admin.userId} is not null`,
      banExpiresAt: userBan.expiresAt,
      banned: sql<boolean>`${userBan.userId} is not null`,
      hasPasskey: sql<boolean>`exists (select 1 from ${passkey} where ${passkey.userId} = ${userTable.id})`,
      adminVerifiedAt: adminVerification.verifiedAt,
    })
    .from(userTable)
    .leftJoin(admin, eq(admin.userId, userTable.id))
    .leftJoin(userBan, eq(userBan.userId, userTable.id))
    .leftJoin(
      adminVerification,
      and(
        eq(adminVerification.sessionId, sessionId),
        eq(adminVerification.userId, userTable.id),
      ),
    )
    .where(eq(userTable.id, userId));
  if (!row) {
    return null;
  }
  return {
    emailVerified: row.emailVerified,
    twoFactorEnabled: row.twoFactorEnabled === true,
    inAdminTable: row.inAdminTable === true,
    banned: row.banned === true && isBanActive({ expiresAt: row.banExpiresAt }),
    hasPasskey: row.hasPasskey === true,
    adminVerifiedAt: toDate(row.adminVerifiedAt),
  };
}

/**
 * The session of a request with these headers (client IP already
 * recomputed), verified against the database, with the account's admin and
 * ban facts: the one lookup and the one predicate behind both
 * `getCurrentSession` and `canEnterAdminArea`. `refresh: false` never
 * extends the session (no cookie to write).
 */
async function resolveSession(
  requestHeaders: Headers,
  { refresh, cookieOf }: { refresh: boolean; cookieOf: SentCookies },
): Promise<CurrentSession | null> {
  const result = await getAuth().api.getSession({
    headers: requestHeaders,
    query: refresh
      ? { disableCookieCache: true }
      : { disableCookieCache: true, disableRefresh: true },
  });
  if (!result) {
    return null;
  }
  const { user, session } = result;
  const facts = await readAccountFacts(user.id, session.id);
  // A banned account is signed out, whatever its session row says.
  if (!facts || facts.banned) {
    return null;
  }
  const status = adminStatus(facts);
  return {
    adminArea: status.isAdmin
      ? adminAreaStatus({
          hasPasskey: facts.hasPasskey,
          verifiedAt: provenAt(
            cookieOf,
            "verified",
            session.id,
            facts.adminVerifiedAt,
          ),
        })
      : null,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image ?? null,
      emailVerified: facts.emailVerified,
      twoFactorEnabled: facts.twoFactorEnabled,
      createdAt: user.createdAt,
      isAdmin: status.isAdmin,
      adminNeedsTwoFactor: status.adminNeedsTwoFactor,
    },
    session: {
      id: session.id,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      reauthenticatedAt: toDate(session.reauthenticatedAt),
    },
  };
}

/** The current session, verified against the database, or null. */
export const getCurrentSession = cache(
  async (): Promise<CurrentSession | null> => {
    // Headers first: reading them is what defers this to request time while
    // a page prerenders (no Better Auth, no runtime secrets, at build).
    const requestHeaders = await authRequestHeaders();
    return resolveSession(requestHeaders, {
      refresh: true,
      cookieOf: await currentCookies(),
    });
  },
);

/**
 * For the proxy (`src/proxy.ts`) only: whether the request may reach the
 * admin pages at all, from its own headers (the proxy has no
 * `next/headers` and no React request cache). True for an admin and for a
 * granted admin without two-factor (the layout shows them how to turn it
 * on); false for everyone else, who gets the ordinary 404 before any admin
 * page renders. Same lookup and predicate as `getCurrentSession`.
 *
 * An extra layer, never the boundary: every admin page still calls
 * `requireAdmin()`, every admin action and route its own admin check, and
 * every function in `src/lib/admin/` asserts its `AdminContext`.
 */
export async function canEnterAdminArea(
  requestHeaders: Headers,
): Promise<boolean> {
  const current = await resolveSession(
    withTrustedClientIp(requestHeaders, env.TRUST_CLOUDFLARE_PROXY),
    { refresh: false, cookieOf: cookiesIn(requestHeaders) },
  );
  return Boolean(
    current && (current.user.isAdmin || current.user.adminNeedsTwoFactor),
  );
}

/**
 * The signed-in user, or null for anonymous visitors.
 * @public Part of the session contract.
 */
export async function getCurrentUser(): Promise<SessionUser | null> {
  return (await getCurrentSession())?.user ?? null;
}

/**
 * For pages and layouts: the signed-in user, or a redirect to sign-in.
 * `returnTo` (a same-origin path) is where sign-in sends them back.
 */
export async function requireUser(returnTo?: string): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    const next = returnTo ? safeRedirectPath(returnTo, "") : "";
    redirectTo(
      next && next !== "/"
        ? `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`
        : SIGN_IN_PATH,
    );
  }
  return user;
}

/**
 * Whether a session a response was started for still exists. For a response
 * that goes on for minutes: signing out, or revoking the session on another
 * device, must end it too.
 */
export async function isSessionLive(sessionId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: sessionTable.id })
    .from(sessionTable)
    .where(
      and(
        eq(sessionTable.id, sessionId),
        gt(sessionTable.expiresAt, sql`now()`),
      ),
    );
  return row !== undefined;
}

/** Thrown by `requireApiUser()`; carries the HTTP status to answer with. */
export class UnauthorizedError extends Error {
  readonly status = 401;
  constructor() {
    super("Unauthorized");
    this.name = "UnauthorizedError";
  }
}

/**
 * For route handlers and server actions: the signed-in user, or throws
 * `UnauthorizedError` (never redirects). Route handlers can let
 * `withUser()` turn it into a 401; server actions can use `runAction()` from
 * `@/lib/auth/action`.
 */
export async function requireApiUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}

/** The JSON 401 every API route answers anonymous requests with. */
export function unauthorizedResponse(): Response {
  return Response.json(
    { error: "unauthorized" },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

// --- Admin ----------------------------------------------------------------------

declare const adminBrand: unique symbol;

/**
 * Proof that the current request is an admin's. Only this module creates
 * one (`getAdminContext`), and every admin data function and action checks
 * it with `assertAdmin` at run time, so a cast or a hand-made object does
 * not pass.
 */
export type AdminContext = {
  readonly user: SessionUser;
  readonly session: CurrentSession["session"];
  readonly [adminBrand]: true;
};

const issuedAdminContexts = new WeakSet<object>();

/**
 * The admin context of this request: an admin whose session passed a
 * passkey check in the last 15 minutes. Null for everyone else.
 */
const getAdminContext = cache(async (): Promise<AdminContext | null> => {
  const current = await getCurrentSession();
  if (!current?.user.isAdmin || current.adminArea !== "open") {
    return null;
  }
  const context = {
    user: current.user,
    session: current.session,
  } as AdminContext;
  issuedAdminContexts.add(context);
  return Object.freeze(context);
});

/** Thrown for anyone who is not an admin; route handlers answer 404. */
export class NotAdminError extends Error {
  readonly status = 404;
  constructor() {
    super("Not found");
    this.name = "NotAdminError";
  }
}

/**
 * An admin whose session has no recent passkey check (or no passkey).
 * Still a `NotAdminError`, so admin routes answer it with the same 404;
 * admin actions tell the admin's own browser to check the passkey
 * (`code: "verify-admin"`).
 */
export class AdminVerificationRequiredError extends NotAdminError {
  constructor() {
    super();
    this.name = "AdminVerificationRequiredError";
  }
}

/** Throws unless `context` came from `getAdminContext` in this process. */
export function assertAdmin(context: AdminContext): void {
  if (
    typeof context !== "object" ||
    context === null ||
    !issuedAdminContexts.has(context)
  ) {
    throw new NotAdminError();
  }
}

/** What the admin area shows the signed-in user. */
export type AdminGate =
  | { status: "admin"; admin: AdminContext }
  /** Granted, but two-factor is off: show them how to turn it on. */
  | { status: "needs-two-factor"; user: SessionUser }
  /** An admin without a passkey: show them where to add one. */
  | { status: "needs-passkey"; user: SessionUser }
  /** An admin with a passkey, no recent check on this session: ask. */
  | { status: "needs-verification"; user: SessionUser }
  /** Anyone else (anonymous included): the pages answer for them. */
  | { status: "none" };

/**
 * For the admin layout: what to frame the page with. Never redirects or
 * throws (the page under it does: `requireAdmin`), so the 404 comes from
 * the page segment like any other not-found page. A granted admin without
 * two-factor must be shown nothing but how to turn it on; an admin without
 * a recent passkey check gets no shell (the page sends them to the check).
 */
export async function getAdminGate(): Promise<AdminGate> {
  const context = await getAdminContext();
  if (context) {
    return { status: "admin", admin: context };
  }
  const current = await getCurrentSession();
  if (current?.user.adminNeedsTwoFactor) {
    return { status: "needs-two-factor", user: current.user };
  }
  if (current?.user.isAdmin && current.adminArea !== "open") {
    const status = current.adminArea ?? "needs-verification";
    return { status, user: current.user };
  }
  return { status: "none" };
}

/**
 * For admin pages: the admin context, a sign-in redirect for anonymous
 * visitors (`returnTo` as for `requireUser`), or the app's ordinary 404 for
 * everyone else, a granted admin without two-factor included (the layout
 * shows them the notice instead). The area's existence is not revealed.
 * An admin without a recent passkey check goes to the check
 * (`/admin/verify`), then back to `returnTo`.
 */
export async function requireAdmin(returnTo?: string): Promise<AdminContext> {
  const user = await requireUser(returnTo);
  const context = await getAdminContext();
  if (context) {
    return context;
  }
  if (user.isAdmin) {
    redirectTo(
      `${ADMIN_VERIFY_PATH}?next=${encodeURIComponent(adminReturnPath(returnTo))}`,
    );
  }
  notFound();
}

/**
 * For admin route handlers, server actions and data functions: the admin
 * context, or `NotAdminError` (anonymous visitors included).
 */
export async function requireAdminApi(): Promise<AdminContext> {
  const context = await getAdminContext();
  if (context) {
    return context;
  }
  if ((await getCurrentUser())?.isAdmin) {
    throw new AdminVerificationRequiredError();
  }
  throw new NotAdminError();
}

/** The 404 every admin API answers non-admins with (like an unknown route). */
export function notFoundResponse(): Response {
  return Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}
