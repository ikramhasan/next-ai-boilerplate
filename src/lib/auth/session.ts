import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { env } from "@/env";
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
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image ?? null,
        emailVerified: user.emailVerified,
        twoFactorEnabled: user.twoFactorEnabled === true,
        createdAt: user.createdAt,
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
