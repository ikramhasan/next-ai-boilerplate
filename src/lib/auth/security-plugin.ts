import "server-only";
import type { BetterAuthPlugin } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { user as userTable } from "@/db/schema/auth";
import { env } from "@/env";
import {
  DEFAULT_LOCALE,
  isLocale,
  type Locale,
  localeOfRequest,
  readLocaleCookie,
} from "@/i18n/config";
import { localeCookie } from "@/i18n/cookie";
import { messageKey } from "@/i18n/keys";
import { translateKey } from "@/i18n/server";
import { isUserBanned, SIGNUPS_CLOSED_MESSAGE } from "@/lib/admin/enforcement";
import { passkeyChangeRuleFor } from "@/lib/auth/admin-verification";
import { type AuthEventType, recordAuthEvent } from "@/lib/auth/audit";
import {
  DEVICE_MAX_AGE_SECONDS,
  deviceCookieName,
  newDeviceToken,
} from "@/lib/auth/device-token";
import { isEmailDomainRefused } from "@/lib/auth/email-domains";
import { mailboxOf } from "@/lib/auth/mailbox";
import { notifyPasswordChanged } from "@/lib/auth/notices";
import { consumeRateLimit, emailKey } from "@/lib/auth/rate-limit";
import {
  carryDevice,
  deviceTokenOf,
  findLiveSession,
  forgetDevices,
  type LiveSession,
  noteSignIn,
} from "@/lib/auth/sign-in-devices";
import { isSessionFresh } from "@/lib/auth/sudo";
import { GIFT_COOKIE } from "@/lib/gifts/code";
import { log } from "@/lib/log";
import { REFERRAL_COOKIE, referralCodeOfCookies } from "@/lib/referrals/code";
import { mayCreateAccount } from "@/lib/waitlist/store";

/*
 * The app's own Better Auth plugin: banned sessions refused, input rules
 * Better Auth does not have, per-account rate limits, the "recently
 * re-authenticated" gate for passkey changes (and, for admin accounts, the
 * admin passkey rule), and the audit log.
 *
 * It must come after `twoFactor` in the plugin list. Plugin after-hooks run
 * in plugin order, and the two-factor plugin is what turns a password sign-in
 * into a pending second-factor challenge (it deletes the new session). Run
 * earlier, we would log a sign-in that never happened.
 */

/**
 * Names: 1-100 visible characters, no control characters. The issue
 * messages are message keys: translate them (`translateKey`) before they
 * reach anyone.
 */
export const nameSchema = z
  .string()
  .trim()
  .min(1, messageKey("auth.server.nameRequired"))
  .max(100, messageKey("auth.server.nameTooLong"))
  .regex(/^[^\p{Cc}\p{Cf}]+$/u, messageKey("auth.server.nameInvalid"));

/** Per-email limits, on top of Better Auth's per-IP ones. */
const EMAIL_LIMITS: Record<string, { window: number; max: number }> = {
  "/sign-in/email": { window: 15 * 60, max: 10 },
  "/sign-up/email": { window: 60 * 60, max: 3 },
  "/request-password-reset": { window: 15 * 60, max: 3 },
  "/send-verification-email": { window: 15 * 60, max: 3 },
};

/** Endpoints that need a fresh session (password re-entered recently). */
const SUDO_PATHS = new Set([
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
]);

const SIGN_IN_METHOD: Record<string, string> = {
  "/sign-in/email": "password",
  "/passkey/verify-authentication": "passkey",
  "/two-factor/verify-totp": "totp",
  "/two-factor/verify-backup-code": "backup_code",
};

/** Successful calls on these paths are logged as these events. */
const SUCCESS_EVENTS: Record<string, AuthEventType> = {
  "/change-password": "password_changed",
  "/two-factor/disable": "two_factor_disabled",
  "/two-factor/generate-backup-codes": "backup_codes_regenerated",
  "/passkey/verify-registration": "passkey_added",
  "/passkey/delete-passkey": "passkey_removed",
};

function bodyOf(ctx: { body?: unknown }): Record<string, unknown> {
  return ctx.body && typeof ctx.body === "object"
    ? (ctx.body as Record<string, unknown>)
    : {};
}

function requestHeaders(ctx: {
  headers?: Headers;
  request?: Request;
}): Headers | null {
  return ctx.request?.headers ?? ctx.headers ?? null;
}

function errorCode(value: unknown): string | null {
  if (!isAPIError(value)) {
    return null;
  }
  const code = (value.body as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : String(value.status);
}

type Body = Record<string, unknown>;
type SessionLookup = () => Promise<{
  user: {
    id: string;
    email: string;
    name: string;
    twoFactorEnabled?: boolean | null;
  };
  session: { id: string; createdAt: unknown; reauthenticatedAt?: unknown };
} | null>;

function reject(code: string, message: string): never {
  throw APIError.from("BAD_REQUEST", { code, message });
}

/** A name that breaks `nameSchema`, refused in the requester's language. */
function checkName(name: unknown, locale: Locale) {
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.message ?? "";
    reject("INVALID_NAME", translateKey(locale, key) ?? "Invalid name.");
  }
}

/** Input rules Better Auth does not enforce itself. Throws on violation. */
function checkInput(path: string, body: Body, locale: Locale) {
  const profileWrite = path === "/sign-up/email" || path === "/update-user";
  // Profile photos only come through our own upload routes, which decode and
  // re-encode them. A client-chosen `image` URL would let anyone point their
  // avatar at a tracking pixel.
  if (profileWrite && body.image !== undefined) {
    reject("IMAGE_NOT_ALLOWED", "Change your photo with the photo uploader.");
  }
  if (profileWrite && body.name !== undefined) {
    checkName(body.name, locale);
  }
  // The address moves only through `email-change.ts` (codes to both
  // addresses, typed into the session that asked). Better Auth's own
  // `/change-email` confirms by link and trusts the session alone; it is
  // off in `auth.ts`, and refused here so turning it on is not enough.
  if (path === "/change-email") {
    reject("CHANGE_EMAIL_DISABLED", "Change your email in Settings.");
  }
  if (path === "/update-user" && body.email !== undefined) {
    reject("EMAIL_NOT_ALLOWED", "Change your email in Settings.");
  }
  // A trusted device skips the second factor for 30 days. Not offered: every
  // password sign-in of a 2FA user needs a code.
  if (path.startsWith("/two-factor/") && body.trustDevice === true) {
    reject("TRUST_DEVICE_DISABLED", "Remembering devices is turned off.");
  }
  // Registering a passkey adds a credential to the signed-in account; it
  // must not also sign in again. A new session would count as freshly
  // authenticated (`isSessionFresh`) and so renew the sudo window from
  // nothing but the current cookie.
  if (
    path === "/passkey/verify-registration" &&
    body.createSession !== undefined
  ) {
    reject("CREATE_SESSION_DISABLED", "Adding a passkey does not sign in.");
  }
  // Account deletion always re-checks the password (Better Auth would
  // otherwise accept a recent session alone).
  const password = body.password;
  if (
    path === "/delete-user" &&
    (typeof password !== "string" || password.length === 0)
  ) {
    reject("PASSWORD_REQUIRED", "Enter your password to delete your account.");
  }
}

/**
 * Closed sign-ups refuse `/sign-up/email` unless the address was invited
 * from the waitlist (`mayCreateAccount`), before Better Auth looks the
 * address up, so a new and a registered address get the same answer. The
 * captcha plugin (`onRequest`) has run by then: telling an invited address
 * from another costs a solved captcha per try.
 */
async function enforceSignupsOpen(path: string, body: Body) {
  if (path !== "/sign-up/email") {
    return;
  }
  if (!(await mayCreateAccount(body.email))) {
    throw APIError.from("FORBIDDEN", {
      code: "SIGNUPS_CLOSED",
      message: SIGNUPS_CLOSED_MESSAGE,
    });
  }
}

/**
 * Disposable addresses cannot sign up. Refused here, not only when the
 * account is created, so an address with an account from before the rule
 * gets the same answer as a new one. It depends on the domain alone.
 */
async function refuseDisposableEmail(path: string, body: Body) {
  if (
    path === "/sign-up/email" &&
    typeof body.email === "string" &&
    (await isEmailDomainRefused(body.email))
  ) {
    reject("DISPOSABLE_EMAIL", "Use a permanent email address.");
  }
}

/** Per-email limits, independent of the caller's IP. */
async function enforceEmailLimit(path: string, body: Body) {
  const limit = EMAIL_LIMITS[path];
  if (!(limit && typeof body.email === "string")) {
    return;
  }
  // Every spelling of an inbox shares its sign-up limit.
  const email = path === "/sign-up/email" ? mailboxOf(body.email) : body.email;
  const result = await consumeRateLimit(
    `email:${path}:${emailKey(email)}`,
    limit,
  );
  if (!result.allowed) {
    throw new APIError(
      "TOO_MANY_REQUESTS",
      {
        code: "TOO_MANY_REQUESTS",
        message: "Too many attempts. Try again later.",
      },
      { "X-Retry-After": String(result.retryAfter) },
    );
  }
}

/** Second-factor checks: a sign-in's, an enrollment's, or a step-up's. */
const SECOND_FACTOR_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
]);

/**
 * Better Auth asks only for the password here; the app's server actions
 * (`two-factor-actions.ts`) also ask for a second-factor code, so these
 * are never served over HTTP (also left out of the `route.ts` allowlist).
 */
const SERVER_ONLY_PATHS = new Set([
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
]);

function refuseServerOnly(path: string, http: boolean) {
  if (http && SERVER_ONLY_PATHS.has(path)) {
    throw APIError.from("NOT_FOUND", {
      code: "NOT_FOUND",
      message: "Not found.",
    });
  }
}

/**
 * Adding or removing a passkey. A passkey opens the admin area, so an
 * admin account's passkeys change only from a session that passed the
 * passkey check, or, for the first one, proved the password and the
 * two-factor code (`passkeyChangeRuleFor`). Everyone needs a fresh session,
 * except an admin adding a first passkey (the proof was just made).
 */
async function checkPasskeyChange(
  session: NonNullable<Awaited<ReturnType<SessionLookup>>>,
  headers: Headers | null,
) {
  const rule = await passkeyChangeRuleFor(
    session.user.id,
    session.session.id,
    headers,
  );
  if (rule === "refused") {
    throw APIError.from("FORBIDDEN", {
      code: "ADMIN_PASSKEY_RULE",
      message: "Unlock admin first.",
    });
  }
  if (rule !== "enrolling" && !isSessionFresh(session.session)) {
    throw APIError.from("FORBIDDEN", {
      code: "SESSION_NOT_FRESH",
      message: "Confirm your password to continue.",
    });
  }
}

/** Sudo gate, sign-out audit, and enrollment and step-up detection. */
async function sessionChecks(
  path: string,
  lookup: SessionLookup,
  headers: Headers | null,
  http: boolean,
  marks: {
    enrollment: (userId: string) => void;
    stepUp: () => void;
  },
) {
  const needsSession =
    SUDO_PATHS.has(path) ||
    path === "/sign-out" ||
    SECOND_FACTOR_PATHS.has(path);
  if (!needsSession) {
    return;
  }
  const session = await lookup();
  if (!session) {
    return;
  }
  if (SUDO_PATHS.has(path)) {
    await checkPasskeyChange(session, headers);
  }
  if (path === "/sign-out") {
    await recordAuthEvent({
      type: "sign_out",
      userId: session.user.id,
      headers,
    });
  }
  if (SECOND_FACTOR_PATHS.has(path)) {
    if (session.user.twoFactorEnabled === true) {
      // Signed in with two-factor on: a code asked for again before a
      // sensitive change (`step-up.ts`). Only server actions ask, under
      // their own rate limits: over HTTP this would be an endless supply
      // of guesses at the code, with nothing but Better Auth's per-IP limit.
      if (http) {
        throw APIError.from("FORBIDDEN", {
          code: "STEP_UP_NOT_ALLOWED",
          message: "Already signed in.",
        });
      }
      marks.stepUp();
    } else if (path === "/two-factor/verify-totp") {
      // Signed in and verifying a code: this is enrollment, not sign-in.
      marks.enrollment(session.user.id);
    }
  }
}

type Outcome = {
  path: string;
  failed: boolean;
  returned: unknown;
  headers: Headers | null;
  newUser: { id: string; email: string; name: string } | null;
  enrollingUserId: string | undefined;
  stepUp: boolean;
};

async function auditSignIn(outcome: Outcome, method: string) {
  const { failed, newUser, headers, returned } = outcome;
  if (!failed && newUser) {
    await recordAuthEvent({
      type: "sign_in",
      userId: newUser.id,
      headers,
      detail: { method },
    });
    return;
  }
  if (failed) {
    const secondFactor = method === "totp" || method === "backup_code";
    await recordAuthEvent({
      type: secondFactor ? "two_factor_failed" : "sign_in_failed",
      headers,
      detail: { method, reason: errorCode(returned) },
    });
  }
}

async function auditOutcome(outcome: Outcome, lookup: SessionLookup) {
  const { path, failed, headers } = outcome;
  if (outcome.stepUp) {
    // A success is logged by the caller, as what it was for.
    if (failed) {
      await recordAuthEvent({
        type: "two_factor_failed",
        userId: outcome.newUser?.id ?? null,
        headers,
        detail: {
          method: SIGN_IN_METHOD[path] ?? null,
          reason: errorCode(outcome.returned),
          stepUp: true,
        },
      });
    }
    return;
  }
  if (outcome.enrollingUserId) {
    if (!failed) {
      await recordAuthEvent({
        type: "two_factor_enabled",
        userId: outcome.enrollingUserId,
        headers,
      });
    }
    return;
  }
  const method = SIGN_IN_METHOD[path];
  if (method) {
    await auditSignIn(outcome, method);
    return;
  }
  const event = SUCCESS_EVENTS[path];
  if (!event || failed) {
    return;
  }
  // Changing the password replaces the session, so prefer the new one.
  const user =
    outcome.newUser ?? (await lookup().catch(() => null))?.user ?? null;
  await recordAuthEvent({ type: event, userId: user?.id ?? null, headers });
  if (path === "/change-password" && user) {
    notifyPasswordChanged(user, "changed", headers);
    await forgetDevices(user.id, "recent", headers);
  }
}

type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/**
 * Every HTTP request to Better Auth whose session belongs to a banned user
 * is refused, and the user's sessions are deleted. A ban deletes them
 * already, but a sign-in racing it could leave one behind, and Better
 * Auth's own endpoints (`get-session`, `update-user`, two-factor, passkeys,
 * `delete-user`) know nothing of bans. `get-session` answers as signed out
 * (it reads the session again, finds none and clears the cookie); every
 * other endpoint gets a 401. Requests from server code (`auth.api.*`) are
 * not HTTP requests and are left to `getCurrentSession`, which treats a
 * banned user as signed out.
 *
 * The lookup leaves `ctx.context.session` as it found it, so endpoints and
 * the audit hook see what they would have seen without this check.
 */
async function refuseBannedSession(ctx: HookContext) {
  if (!ctx.request) {
    return;
  }
  const previous = ctx.context.session;
  const found = await getSessionFromCtx(ctx, { disableRefresh: true });
  ctx.context.session = previous ?? null;
  if (!(found && (await isUserBanned(found.user.id)))) {
    return;
  }
  await ctx.context.internalAdapter.deleteUserSessions(found.user.id);
  ctx.context.session = null;
  if (ctx.path === "/get-session") {
    return;
  }
  throw APIError.from("UNAUTHORIZED", {
    code: "UNAUTHORIZED",
    message: "Unauthorized",
  });
}

/**
 * Minimum time (ms) from the end of the captcha and breach checks to the
 * response, on endpoints whose work differs between a known and an unknown
 * email (hashing, inserts, sending mail, storing a sign-up photo). Measured
 * after the third-party calls so their latency cannot widen the gap; the
 * floors sit well above the slowest branch.
 */
const TIMING_FLOORS: Record<string, number> = {
  "/sign-in/email": 500,
  "/sign-up/email": 900,
  "/request-password-reset": 400,
  "/send-verification-email": 400,
};
const startedAt = new WeakMap<object, number>();

async function padToFloor(path: string, key: object) {
  const floor = TIMING_FLOORS[path];
  const start = startedAt.get(key);
  if (floor === undefined || start === undefined) {
    return;
  }
  const remaining = floor - (performance.now() - start);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

/**
 * A new session (any way of signing in) settles the language between this
 * browser and the account:
 *
 * - The browser has a locale cookie: it only ever holds a choice made in
 *   this browser (a switcher, or an earlier sign-in), so it wins (the page
 *   someone signs in from stays in the language they picked there) and is
 *   saved to the account, for their other devices.
 * - No cookie (a new browser): the account's language, if it has one, is
 *   set for this browser, so the first page after sign-in is already in it.
 */
async function settleLocale(ctx: HookContext) {
  const user = ctx.context.newSession?.user;
  if (!user) {
    return;
  }
  const chosen = readLocaleCookie(requestHeaders(ctx)?.get("cookie") ?? null);
  const saved: unknown = user.locale;
  if (chosen) {
    if (chosen !== saved) {
      await db
        .update(userTable)
        .set({ locale: chosen })
        .where(eq(userTable.id, user.id));
    }
    return;
  }
  if (isLocale(saved)) {
    const cookie = localeCookie(saved);
    ctx.setCookie(cookie.name, cookie.value, cookie.options);
  }
}

/**
 * Whoever signs in has an account, so the invite this browser carries is
 * used up: the next account made here is not the same friend's. Not at
 * sign-up: someone who mistyped their address signs up again. A gift link's
 * code goes too: it is for the next sign-in only (`proxy.ts`), so nobody is
 * sent to a gift they passed over again and again.
 */
function forgetInvite(ctx: HookContext) {
  if (!ctx.context.newSession) {
    return;
  }
  const cookies = requestHeaders(ctx)?.get("cookie") ?? null;
  if (referralCodeOfCookies(cookies)) {
    ctx.setCookie(REFERRAL_COOKIE, "", { path: "/", maxAge: 0 });
  }
  if (cookies?.includes(`${GIFT_COOKIE}=`)) {
    ctx.setCookie(GIFT_COOKIE, "", { path: "/", maxAge: 0 });
  }
}

/**
 * Where a new session replaces the one the request came with, for the same
 * user. Everywhere else a new session is a sign-in: a path missing here sends
 * an email too many, never one too few.
 */
const REPLACES_SESSION = /^\/(?:change-password$|two-factor\/)/;

/** The session a request came with, for `noteDevice` (the after hook). */
const cameWith = new WeakMap<object, LiveSession>();

/** `/get-session` never starts a session, and runs on every request. */
async function rememberSession(ctx: HookContext) {
  if (ctx.path === "/get-session") {
    return;
  }
  const token = await ctx.getSignedCookie(
    ctx.context.authCookies.sessionToken.name,
    ctx.context.secret,
  );
  const live = token ? await findLiveSession(token) : null;
  if (live) {
    cameWith.set(ctx.context, live);
  }
}

/**
 * A session began in this request: remember its device, and email the user
 * when it is a new one (`sign-in-devices.ts`). Here rather than by listing
 * the ways to sign in, so one added later is covered: only a session that
 * replaces the one the request came with (a password change, two-factor
 * turned on or off) is not a sign-in. A password sign-in that still needs
 * its second factor has no new session here. A failure is logged: it must
 * not turn a good sign-in into an error.
 */
async function noteDevice(ctx: HookContext) {
  const begun = ctx.context.newSession;
  if (!begun || ctx.path === "/get-session") {
    return;
  }
  const before = cameWith.get(ctx.context);
  if (before?.id === begun.session.id) {
    return;
  }
  const headers = requestHeaders(ctx);
  try {
    if (before?.userId === begun.user.id && REPLACES_SESSION.test(ctx.path)) {
      if (before.deviceId) {
        await carryDevice(before.deviceId, begun.session.id);
      }
      return;
    }
    // Kept when there is one: other accounts used in this browser know it.
    const token = deviceTokenOf(headers) ?? newDeviceToken();
    const secure = env.BETTER_AUTH_URL.startsWith("https:");
    ctx.setCookie(deviceCookieName(secure), token, {
      path: "/",
      maxAge: DEVICE_MAX_AGE_SECONDS,
      sameSite: "lax",
      httpOnly: true,
      secure,
    });
    const signIn = {
      user: begun.user,
      sessionId: begun.session.id,
      token,
      userAgent: headers?.get("user-agent") ?? null,
    };
    // Once more after a failure (a dropped connection): nothing else would
    // ever tell the user about this session.
    await noteSignIn(signIn).catch(() => noteSignIn(signIn));
  } catch (error) {
    log.error("[auth] failed to note a sign-in's device", error);
  }
}

/**
 * Users mid-enrollment have a session; users signing in with a second
 * factor do not. Remembered per request between the before and after hooks.
 */
const enrollingUser = new WeakMap<object, string>();
const steppingUp = new WeakSet<object>();

export const appSecurity = () =>
  ({
    id: "app-security",
    hooks: {
      before: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            if (TIMING_FLOORS[ctx.path] !== undefined) {
              startedAt.set(ctx.context, performance.now());
            }
            await refuseBannedSession(ctx);
            refuseServerOnly(ctx.path, Boolean(ctx.request));
            await rememberSession(ctx);
            const body = bodyOf(ctx);
            const headers = requestHeaders(ctx);
            checkInput(
              ctx.path,
              body,
              headers ? localeOfRequest(headers) : DEFAULT_LOCALE,
            );
            await enforceSignupsOpen(ctx.path, body);
            await refuseDisposableEmail(ctx.path, body);
            await enforceEmailLimit(ctx.path, body);
            await sessionChecks(
              ctx.path,
              () => getSessionFromCtx(ctx),
              requestHeaders(ctx),
              Boolean(ctx.request),
              {
                enrollment: (userId) => enrollingUser.set(ctx.context, userId),
                stepUp: () => steppingUp.add(ctx.context),
              },
            );
          }),
        },
      ],
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            await padToFloor(ctx.path, ctx.context);
            const returned = ctx.context.returned;
            // Before the language: the email uses the one the account had.
            await noteDevice(ctx);
            await settleLocale(ctx);
            forgetInvite(ctx);
            await auditOutcome(
              {
                path: ctx.path,
                failed:
                  isAPIError(returned) ||
                  (returned instanceof Response && !returned.ok),
                returned,
                headers: requestHeaders(ctx),
                newUser:
                  ctx.context.newSession?.user ??
                  ctx.context.session?.user ??
                  null,
                enrollingUserId: enrollingUser.get(ctx.context),
                stepUp: steppingUp.has(ctx.context),
              },
              () => getSessionFromCtx(ctx),
            );
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
