import { log } from "@/lib/log";
import "server-only";
import { env } from "@/env";
import { withAnalyticsUser } from "@/lib/analytics/server";
import { safePath } from "@/lib/analytics/urls";
import { ADMIN_VERIFY_ERROR } from "@/lib/auth/redirect";
import {
  type AdminContext,
  AdminVerificationRequiredError,
  NotAdminError,
  notFoundResponse,
  requireAdminApi,
  requireApiUser,
  type SessionUser,
  UnauthorizedError,
  unauthorizedResponse,
} from "@/lib/auth/session";

/**
 * The app's own origin (`BETTER_AUTH_URL`). Read on use, not on import:
 * `next build` loads this without the runtime environment.
 */
export const appOrigin = () => new URL(env.BETTER_AUTH_URL).origin;

/**
 * CSRF guard for our own state-changing route handlers (Better Auth checks
 * its own; Next.js checks server actions). The browser's `Origin` must be
 * the app's origin. Without an Origin header we accept only a browser that
 * says the request is same-origin (`Sec-Fetch-Site`); anything else,
 * including non-browser clients that send neither, is refused.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin !== null) {
    return origin === appOrigin();
  }
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export function forbiddenResponse(): Response {
  return Response.json(
    { error: "forbidden" },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const logged = new WeakSet<object>();

/**
 * Once per error: from inside the user's analytics context when the handler
 * threw it, else (the session lookup failed) from outside.
 */
function logUnhandled(error: unknown): void {
  if (error instanceof UnauthorizedError) {
    return;
  }
  if (typeof error === "object" && error !== null) {
    if (logged.has(error)) {
      return;
    }
    logged.add(error);
  }
  log.error("[api] unhandled error", error);
}

/**
 * Wrap a route handler that needs the signed-in user:
 *
 *   export const POST = withUser(async (request, { user }) => { ... });
 *
 * Anonymous requests get a 401 JSON response, cross-origin state-changing
 * requests a 403, and unexpected errors a generic 500 (details go to the
 * server log, never to the client).
 */
export function withUser<Context>(
  handler: (
    request: Request,
    context: Context & { user: SessionUser },
  ) => Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    if (!(SAFE_METHODS.has(request.method) || isSameOriginRequest(request))) {
      return forbiddenResponse();
    }
    try {
      const user = await requireApiUser();
      return await withAnalyticsUser(
        user.id,
        request.headers,
        `${request.method} ${safePath(new URL(request.url).pathname)}`,
        () => handler(request, { ...context, user }),
        logUnhandled,
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        return unauthorizedResponse();
      }
      logUnhandled(error);
      return Response.json(
        { error: "server_error" },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}

/**
 * Wrap an admin route handler:
 *
 *   export const GET = withAdmin(async (request, { admin }) => { ... });
 *
 * Everyone who is not an admin (anonymous visitors included) gets a 404
 * like an unknown route, before anything else is looked at; an admin whose
 * session has no passkey check in the last 15 minutes gets a 403
 * `{ error: "verify_admin" }` (their own browser, sent to the check); then
 * cross-origin state-changing requests get a 403, and unexpected errors a
 * generic 500.
 */
export function withAdmin<Context>(
  handler: (
    request: Request,
    context: Context & { admin: AdminContext },
  ) => Promise<Response>,
) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      const admin = await requireAdminApi();
      if (!(SAFE_METHODS.has(request.method) || isSameOriginRequest(request))) {
        return forbiddenResponse();
      }
      return await handler(request, { ...context, admin });
    } catch (error) {
      if (error instanceof AdminVerificationRequiredError) {
        // Only an admin's own session gets here: their page tells them to
        // unlock the area again (`fetchAdmin`).
        return Response.json(
          { error: ADMIN_VERIFY_ERROR },
          { status: 403, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (error instanceof NotAdminError) {
        return notFoundResponse();
      }
      log.error("[api] unhandled error", error);
      return Response.json(
        { error: "server_error" },
        { status: 500, headers: { "Cache-Control": "no-store" } },
      );
    }
  };
}
