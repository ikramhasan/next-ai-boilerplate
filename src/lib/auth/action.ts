import "server-only";
import type { z } from "zod";
import { consumeRateLimit, type RateLimitRule } from "@/lib/auth/rate-limit";
import {
  type AdminContext,
  NotAdminError,
  requireAdminApi,
  requireApiUser,
  type SessionUser,
  UnauthorizedError,
} from "@/lib/auth/session";
import { isSessionFresh } from "@/lib/auth/sudo";

/** What every server action returns to the browser. */
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** Mirrors the HTTP status a route handler would use. */
      status: 400 | 401 | 403 | 404 | 429 | 500;
      /** Safe to show to the user: no stack traces, SQL or account hints. */
      error: string;
      /**
       * `reauthenticate`: the action needs a fresh session. Ask for the
       * password with `confirmPassword` (`src/lib/auth/actions.ts`), then
       * send the same action again.
       */
      code?: "reauthenticate";
    };

/** Throw inside `runAction` to answer with a specific, user-safe error. */
export class ActionError extends Error {
  readonly status: 400 | 403 | 404 | 429;
  constructor(status: 400 | 403 | 404 | 429, message: string) {
    super(message);
    this.name = "ActionError";
    this.status = status;
  }
}

/**
 * The body of an authenticated server action. Next.js already checks that
 * the action was posted from our own origin; this adds the session check
 * (401, never a redirect), zod validation of the untrusted input, an
 * optional per-user rate limit, and error mapping:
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
    const user = await requireApiUser();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        error:
          parsed.error.issues[0]?.message ?? "Check the form and try again.",
      };
    }
    if (options.rateLimit) {
      const { name, ...rule } = options.rateLimit;
      const limit = await consumeRateLimit(`action:${name}:${user.id}`, rule);
      if (!limit.allowed) {
        return {
          ok: false,
          status: 429,
          error: "Too many attempts. Try again in a few minutes.",
        };
      }
    }
    return { ok: true, data: await run(parsed.data, user) };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return { ok: false, status: 401, error: "Your session has ended." };
    }
    if (error instanceof ActionError) {
      return { ok: false, status: error.status, error: error.message };
    }
    // `redirect()` and `notFound()` throw on purpose; let Next.js see them.
    if (isNextControlFlow(error)) {
      throw error;
    }
    console.error("[action] unhandled error", error);
    return {
      ok: false,
      status: 500,
      error: "Something went wrong. Try again.",
    };
  }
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
 * The body of an admin server action: the admin check (anyone else gets a
 * 404 result, as if the action did not exist), zod validation, a per-admin
 * rate limit, and for `sudo` actions a session confirmed with the password
 * in the last 10 minutes (`sudo.ts`), else a `reauthenticate` result:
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
    const admin = await requireAdminApi();
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        status: 400,
        error:
          parsed.error.issues[0]?.message ?? "Check the form and try again.",
      };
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
      return {
        ok: false,
        status: 429,
        error: "Too many changes at once. Try again in a minute.",
      };
    }
    if (options.sudo && !isSessionFresh(admin.session)) {
      return {
        ok: false,
        status: 403,
        code: "reauthenticate",
        error: "Confirm your password to continue.",
      };
    }
    return { ok: true, data: await run(parsed.data, admin) };
  } catch (error) {
    if (error instanceof NotAdminError) {
      return { ok: false, status: 404, error: "Not found." };
    }
    if (error instanceof ActionError) {
      return { ok: false, status: error.status, error: error.message };
    }
    if (isNextControlFlow(error)) {
      throw error;
    }
    console.error("[admin-action] unhandled error", error);
    return {
      ok: false,
      status: 500,
      error: "Something went wrong. Try again.",
    };
  }
}
