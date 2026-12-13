import "server-only";
import type { z } from "zod";
import { consumeRateLimit, type RateLimitRule } from "@/lib/auth/rate-limit";
import {
  requireApiUser,
  type SessionUser,
  UnauthorizedError,
} from "@/lib/auth/session";

/** What every server action returns to the browser. */
export type ActionResult<T = null> =
  | { ok: true; data: T }
  | {
      ok: false;
      /** Mirrors the HTTP status a route handler would use. */
      status: 400 | 401 | 403 | 429 | 500;
      /** Safe to show to the user: no stack traces, SQL or account hints. */
      error: string;
    };

/** Throw inside `runAction` to answer with a specific, user-safe error. */
export class ActionError extends Error {
  readonly status: 400 | 403 | 429;
  constructor(status: 400 | 403 | 429, message: string) {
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
