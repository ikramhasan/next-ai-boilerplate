import "server-only";
import { eq, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db/client";
import { admin, userBan } from "@/db/schema/admin";
import { user as userTable } from "@/db/schema/auth";
import { env } from "@/env";
import { adminStatus, isBanActive } from "@/lib/auth/admin-status";
import { getAuth } from "@/lib/auth/auth";
import { withTrustedClientIp } from "@/lib/auth/client-ip";
import { SIGN_IN_PATH } from "@/lib/auth/config";
import { safeRedirectPath } from "@/lib/auth/redirect";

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
 *   `src/app/(app)/layout.tsx`), never at the top of a layout.
 * - Never pass the user (or its id) into a `"use cache"` function as an
 *   authorization decision; resolve the user first, then pass `user.id` into
 *   an unexported cached function that filters by it.
 * - Data the user owns: every query filters by `user.id` from these helpers,
 *   never by an id from the client.
 * - A banned account (an active `user_ban` row) is signed out here, on
 *   every request, whatever its session row says.
 * - Admin power is decided here and nowhere else (AGENTS.md, "Admin"):
 *   `isAdmin` is recomputed from Postgres for every request. Never take a
 *   role from the client, a cookie, a header or a token.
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
 * The account's admin and ban facts, read fresh from Postgres in one
 * statement. Null when the user row is gone.
 */
async function readAccountFacts(userId: string) {
  const [row] = await db
    .select({
      emailVerified: userTable.emailVerified,
      twoFactorEnabled: userTable.twoFactorEnabled,
      inAdminTable: sql<boolean>`${admin.userId} is not null`,
      banExpiresAt: userBan.expiresAt,
      banned: sql<boolean>`${userBan.userId} is not null`,
    })
    .from(userTable)
    .leftJoin(admin, eq(admin.userId, userTable.id))
    .leftJoin(userBan, eq(userBan.userId, userTable.id))
    .where(eq(userTable.id, userId));
  if (!row) {
    return null;
  }
  return {
    emailVerified: row.emailVerified,
    twoFactorEnabled: row.twoFactorEnabled === true,
    inAdminTable: row.inAdminTable === true,
    banned: row.banned === true && isBanActive({ expiresAt: row.banExpiresAt }),
  };
}

/** The current session, verified against the database, or null. */
export const getCurrentSession = cache(
  async (): Promise<CurrentSession | null> => {
    // Headers first: reading them is what defers this to request time while
    // a page prerenders (no Better Auth, no runtime secrets, at build).
    const requestHeaders = await authRequestHeaders();
    const result = await getAuth().api.getSession({
      headers: requestHeaders,
      query: { disableCookieCache: true },
    });
    if (!result) {
      return null;
    }
    const { user, session } = result;
    const facts = await readAccountFacts(user.id);
    // A banned account is signed out, whatever its session row says.
    if (!facts || facts.banned) {
      return null;
    }
    const status = adminStatus(facts);
    return {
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
  },
);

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
    redirect(
      next && next !== "/"
        ? `${SIGN_IN_PATH}?next=${encodeURIComponent(next)}`
        : SIGN_IN_PATH,
    );
  }
  return user;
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

/** The admin context of this request, or null for everyone else. */
const getAdminContext = cache(async (): Promise<AdminContext | null> => {
  const current = await getCurrentSession();
  if (!current?.user.isAdmin) {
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
  /** Anyone else (anonymous included): the pages answer for them. */
  | { status: "none" };

/**
 * For the admin layout: what to frame the page with. Never redirects or
 * throws (the page under it does: `requireAdmin`), so the 404 comes from
 * the page segment like any other not-found page. A granted admin without
 * two-factor must be shown nothing but how to turn it on.
 */
export async function getAdminGate(): Promise<AdminGate> {
  const context = await getAdminContext();
  if (context) {
    return { status: "admin", admin: context };
  }
  const current = await getCurrentUser();
  if (current?.adminNeedsTwoFactor) {
    return { status: "needs-two-factor", user: current };
  }
  return { status: "none" };
}

/**
 * For admin pages: the admin context, a sign-in redirect for anonymous
 * visitors (`returnTo` as for `requireUser`), or the app's ordinary 404 for
 * everyone else, a granted admin without two-factor included (the layout
 * shows them the notice instead). The area's existence is not revealed.
 */
export async function requireAdmin(returnTo?: string): Promise<AdminContext> {
  await requireUser(returnTo);
  const context = await getAdminContext();
  if (!context) {
    notFound();
  }
  return context;
}

/**
 * For admin route handlers, server actions and data functions: the admin
 * context, or `NotAdminError` (anonymous visitors included).
 */
export async function requireAdminApi(): Promise<AdminContext> {
  const context = await getAdminContext();
  if (!context) {
    throw new NotAdminError();
  }
  return context;
}

/** The 404 every admin API answers non-admins with (like an unknown route). */
export function notFoundResponse(): Response {
  return Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}
