import { log } from "@/lib/log";
import "server-only";
import { headers } from "next/headers";
import type { z } from "zod";
import type { MessageKey } from "@/i18n/keys";
import { getRequestLocale, translateKey } from "@/i18n/server";
import { withAnalyticsUser } from "@/lib/analytics/server";
import { consumeRateLimit, type RateLimitRule } from "@/lib/auth/rate-limit";
import { appOrigin } from "@/lib/auth/route";
import {
  type AdminContext,
  AdminVerificationRequiredError,
  type CurrentSession,
  getCurrentSession,
  NotAdminError,
  requireAdminApi,
  requireApiUser,
  type SessionUser,
  UnauthorizedError,
} from "@/lib/auth/session";
import { isPasswordConfirmed } from "@/lib/auth/sudo";

/** What every server action returns to the browser. */
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** Mirrors the HTTP status a route handler would use. */
      status: 400 | 401 | 403 | 404 | 429 | 500;
      /**
       * Safe to show to the user: no stack traces, SQL or account hints.
       * Already in the requester's language.
       */
      error: string;
      /**
       * `reauthenticate`: the action needs the password confirmed on this
       * session in the last 10 minutes. Ask for it with `confirmPassword`
       * (`src/lib/auth/actions.ts`), then send the same action again.
       * `verify-admin`: an admin whose session has no passkey check in the
       * last 15 minutes. Check it (`confirmAdminPasskey`), then send again.
       */
      code?: "reauthenticate" | "verify-admin";
    };

/**
 * Throw inside `runAction` to answer with a specific, user-safe error: a
 * message key (`src/i18n/keys.ts`), translated into the requester's
 * language on the way out.
 *
 *   throw new ActionError(404, "admin.errors.userMissing");
 */
export class ActionError extends Error {
  readonly status: 400 | 403 | 404 | 429;
  readonly key: MessageKey;
  readonly values: Record<string, string | number> | undefined;
  constructor(
    status: 400 | 403 | 404 | 429,
    key: MessageKey,
    values?: Record<string, string | number>,
  ) {
    super(key);
    this.name = "ActionError";
    this.status = status;
    this.key = key;
    this.values = values;
  }
}

/** A failed result, its message in the requester's language. */
async function failure(
  status: 400 | 401 | 403 | 404 | 429 | 500,
  key: MessageKey,
  values?: Record<string, string | number>,
): Promise<Extract<ActionResult, { ok: false }>> {
  const locale = await getRequestLocale();
  return {
    ok: false,
    status,
    error: translateKey(locale, key, values) ?? key,
  };
}

/**
 * The first validation problem, for the user. Schemas name their messages
 * by key (`messageKey(...)`); anything else (zod's own English) becomes
 * the generic "check the form".
 */
async function invalid(error: z.ZodError) {
  const locale = await getRequestLocale();
  const message = error.issues[0]?.message ?? "";
  return {
    ok: false as const,
    status: 400 as const,
    error:
      translateKey(locale, message) ??
      translateKey(locale, "errors.checkForm") ??
      "",
  };
}

/**
 * Whether this server action was posted by a page of the app: its `Origin`
 * header is exactly the app's origin (`BETTER_AUTH_URL`, like
 * `isSameOriginRequest`). Next.js's own check lets through a POST with no
 * `Origin` at all, and compares against `X-Forwarded-Host` when a client
 * sends one; browsers send `Origin` on every POST, forms included, so
 * requiring it costs nothing legitimate.
 */
async function postedFromApp(): Promise<boolean> {
  return (await headers()).get("origin") === appOrigin();
}

/**
 * The body of an authenticated server action: the origin check (a POST
 * that did not come from the app's own pages gets a 403 result), the
 * session check (401, never a redirect), zod validation of the untrusted
 * input, an optional per-user rate limit, and error mapping:
 *
 *   "use server";
 *   export async function renameChat(input: unknown) {
 *     return runAction(renameSchema, input, async (data, user) => {
 *       await db.update(chat).set({ title: data.title })
 *         .where(and(eq(chat.id, data.id), eq(chat.userId, user.id)));
 *       return null;
 *     });
 *   }
 */
export async function runAction<Schema extends z.ZodType, T>(
  schema: Schema,
  input: unknown,
  run: (data: z.infer<Schema>, user: SessionUser) => Promise<T>,
  options: { rateLimit?: { name: string } & RateLimitRule } = {},
): Promise<ActionResult<T>> {
  try {
    if (!(await postedFromApp())) {
      return await failure(403, "errors.reload");
    }
    const user = await requireApiUser();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return await invalid(parsed.error);
    }
    if (options.rateLimit) {
      const { name, ...rule } = options.rateLimit;
      const limit = await consumeRateLimit(`action:${name}:${user.id}`, rule);
      if (!limit.allowed) {
        return await failure(429, "errors.tooManyAttempts");
      }
    }
    const data = await withAnalyticsUser(
      user.id,
      await headers(),
      `action ${options.rateLimit?.name ?? "unnamed"}`,
      () => run(parsed.data, user),
      logUnhandled,
    );
    return { ok: true, data };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return await failure(401, "errors.sessionEnded");
    }
    if (error instanceof ActionError) {
      return await failure(error.status, error.key, error.values);
    }
    // `redirect()` and `notFound()` throw on purpose; let Next.js see them.
    if (isNextControlFlow(error)) {
      throw error;
    }
    logUnhandled(error);
    return await failure(500, "errors.generic");
  }
}

const logged = new WeakSet<object>();

/**
 * Once per error, from inside the user's analytics context when the action
 * threw it. What an action throws on purpose is not logged.
 */
function logUnhandled(error: unknown): void {
  if (
    error instanceof ActionError ||
    error instanceof UnauthorizedError ||
    isNextControlFlow(error)
  ) {
    return;
  }
  if (typeof error === "object" && error !== null) {
    if (logged.has(error)) {
      return;
    }
    logged.add(error);
  }
  log.error("[action] unhandled error", error);
}

function isNextControlFlow(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return (
    typeof digest === "string" &&
    (digest.startsWith("NEXT_REDIRECT") ||
      digest.startsWith("NEXT_HTTP_ERROR_FALLBACK"))
  );
}

/** Admin actions per admin per minute, unless an action sets its own. */
const ADMIN_ACTION_RATE_LIMIT = { window: 60, max: 30 } as const;

/**
 * The body of an admin server action: first the origin (a POST without the
 * app's exact `Origin` gets the same 404 result as a non-admin), then the
 * admin check (anyone else gets a 404 result, as if the action did not
 * exist; an admin without a recent passkey check gets a `verify-admin`
 * result), zod validation, a per-admin rate limit, and for `sudo` actions
 * the password confirmed on this session in the last 10 minutes
 * (`isPasswordConfirmed`, `sudo.ts`; a new session does not count), else a
 * `reauthenticate` result:
 *
 *   "use server";
 *   export async function banUser(input: unknown) {
 *     return runAdminAction(banSchema, input, (data, admin) => ban(admin, data), {
 *       sudo: true,
 *     });
 *   }
 */
export async function runAdminAction<Schema extends z.ZodType, T>(
  schema: Schema,
  input: unknown,
  run: (data: z.infer<Schema>, admin: AdminContext) => Promise<T>,
  options: {
    sudo?: boolean;
    rateLimit?: { name: string } & RateLimitRule;
  } = {},
): Promise<ActionResult<T>> {
  try {
    if (!(await postedFromApp())) {
      throw new NotAdminError();
    }
    const admin = await requireAdminApi();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return await invalid(parsed.error);
    }
    const { name, ...rule } = options.rateLimit ?? {
      name: "all",
      ...ADMIN_ACTION_RATE_LIMIT,
    };
    const limit = await consumeRateLimit(
      `action:admin:${name}:${admin.user.id}`,
      rule,
    );
    if (!limit.allowed) {
      return await failure(429, "errors.tooManyChanges");
    }
    if (options.sudo && !isPasswordConfirmed(admin.session)) {
      return {
        ...(await failure(403, "errors.confirmPassword")),
        code: "reauthenticate",
      };
    }
    return { ok: true, data: await run(parsed.data, admin) };
  } catch (error) {
    if (error instanceof AdminVerificationRequiredError) {
      return {
        ...(await failure(403, "admin.verify.required")),
        code: "verify-admin",
      };
    }
    if (error instanceof NotAdminError) {
      return await failure(404, "errors.notFound");
    }
    if (error instanceof ActionError) {
      return await failure(error.status, error.key, error.values);
    }
    if (isNextControlFlow(error)) {
      throw error;
    }
    log.error("[admin-action] unhandled error", error);
    return await failure(500, "errors.generic");
  }
}

/**
 * The body of the admin passkey check's own actions
 * (`admin-verification-actions.ts`): the origin and the admin check as in
 * `runAdminAction` (anyone else gets the same 404 result), but without
 * asking for the check they perform; then zod and a per-admin rate limit.
 * `run` gets the current session, to bind the check to it.
 */
export async function runAdminVerificationAction<Schema extends z.ZodType, T>(
  schema: Schema,
  input: unknown,
  run: (data: z.infer<Schema>, current: CurrentSession) => Promise<T>,
  rateLimit: { name: string } & RateLimitRule,
): Promise<ActionResult<T>> {
  try {
    if (!(await postedFromApp())) {
      throw new NotAdminError();
    }
    const current = await getCurrentSession();
    if (!current?.user.isAdmin) {
      throw new NotAdminError();
    }
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return await invalid(parsed.error);
    }
    const { name, ...rule } = rateLimit;
    const limit = await consumeRateLimit(
      // Per session: a stolen cookie spending the limit must not lock the
      // admin's own browser out.
      `action:admin:${name}:${current.user.id}:${current.session.id}`,
      rule,
    );
    if (!limit.allowed) {
      return await failure(429, "errors.tooManyAttempts");
    }
    return { ok: true, data: await run(parsed.data, current) };
  } catch (error) {
    if (error instanceof NotAdminError) {
      return await failure(404, "errors.notFound");
    }
    if (error instanceof ActionError) {
      return await failure(error.status, error.key, error.values);
    }
    if (isNextControlFlow(error)) {
      throw error;
    }
    log.error("[admin-verification] unhandled error", error);
    return await failure(500, "errors.generic");
  }
}
