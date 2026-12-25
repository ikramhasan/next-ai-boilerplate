import { log } from "@/lib/log";
import "server-only";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import {
  captcha,
  haveIBeenPwned,
  lastLoginMethod,
  twoFactor,
} from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { siteConfig } from "@/config/site";
import { db } from "@/db/client";
import * as authSchema from "@/db/schema/auth";
import { env } from "@/env";
import { DEFAULT_LOCALE, localeOfRequest } from "@/i18n/config";
import {
  ACCOUNT_SUSPENDED_MESSAGE,
  isUserBanned,
  SIGNUPS_CLOSED_MESSAGE,
} from "@/lib/admin/enforcement";
import { describePerson } from "@/lib/analytics/person";
import { deleteAllUserAttachments } from "@/lib/attachments/store";
import {
  accountOfMailbox,
  notifyAccountExists,
} from "@/lib/auth/account-rules";
import { recordAuthEvent } from "@/lib/auth/audit";
import {
  deleteAllUserAvatars,
  setUserAvatar,
  takePendingAvatar,
} from "@/lib/auth/avatar";
import { CLIENT_IP_HEADER } from "@/lib/auth/client-ip";
import { LAST_LOGIN_METHOD_COOKIE, PASSWORD_RULES } from "@/lib/auth/config";
import { isEmailDomainRefused } from "@/lib/auth/email-domains";
import {
  callbackFromVerificationUrl,
  resetPasswordUrl,
  verifyEmailUrl,
} from "@/lib/auth/links";
import { emailLocale, notifyPasswordChanged } from "@/lib/auth/notices";
import { passwordCheckRetry } from "@/lib/auth/password-check-retry";
import { appSecurity } from "@/lib/auth/security-plugin";
import { forgetAlertedDevices } from "@/lib/auth/sign-in-devices";
import { endSubscriptionForDeletedAccount } from "@/lib/billing/manage";
import { deleteAllUserConnections } from "@/lib/connections/accounts";
import { connectionsEnabled } from "@/lib/connections/config";
import { queueEmail } from "@/lib/email/send";
import {
  resetPasswordTemplate,
  verifyEmailTemplate,
} from "@/lib/email/templates";
import { confirmReferral, recordReferral } from "@/lib/referrals/store";
import { deleteWaitlistEntryOf, mayCreateAccount } from "@/lib/waitlist/store";

const VERIFY_EMAIL_TTL = 60 * 60;
const RESET_PASSWORD_TTL = 30 * 60;

type RateRule = { window: number; max: number };

function accountSuspended() {
  return APIError.from("FORBIDDEN", {
    code: "ACCOUNT_SUSPENDED",
    message: ACCOUNT_SUSPENDED_MESSAGE,
  });
}

/**
 * Better Auth keys its rate limits on the client IP and, when it has none,
 * puts every such request in one shared bucket per endpoint: five failed
 * sign-ins a minute from anyone would lock everyone out. So each rule
 * applies only to requests that carry a per-client IP (`CLIENT_IP_HEADER`,
 * set only by our own code); the others rely on the per-email limits
 * (`security-plugin.ts`) and the captcha.
 */
function perClientRules(
  rules: Record<string, RateRule>,
): Record<string, (request: Request) => RateRule | false> {
  return Object.fromEntries(
    Object.entries(rules).map(([path, rule]) => [
      path,
      (request: Request) =>
        request.headers.get(CLIENT_IP_HEADER) ? rule : false,
    ]),
  );
}

/**
 * Better Auth's log lines, as Better Auth would print them, minus one: its
 * warning that a request without a client IP falls into a shared rate-limit
 * bucket. That never happens here (`perClientRules` skips those requests),
 * so the line would only mislead whoever reads the logs.
 */
function logAuthMessage(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  ...args: unknown[]
) {
  if (message.startsWith("Rate limiting could not determine a client IP")) {
    return;
  }
  const line = `${new Date().toISOString()} ${level.toUpperCase()} [Better Auth]: ${message}`;
  if (level === "error") {
    log.error(line, ...args);
  } else if (level === "warn") {
    log.warn(line, ...args);
  } else {
    log.info(line, ...args);
  }
}

/*
 * The instance is built on first use, not when this module loads: `next
 * build` loads every route's modules without the runtime environment (an
 * image is built without secrets), and Better Auth reads its secret and
 * URL as soon as it is constructed.
 */
function createAuth() {
  const appUrl = new URL(env.BETTER_AUTH_URL);
  const appOrigin = appUrl.origin;
  const isHttps = appUrl.protocol === "https:";
  const isLoopback = ["localhost", "127.0.0.1", "[::1]"].includes(
    appUrl.hostname,
  );

  // Production cookies must be Secure, which needs an https origin. Plain
  // http is only allowed for a production build served on this machine
  // (the e2e suite on http://localhost:3939, a local container).
  if (env.NODE_ENV === "production" && !isHttps && !isLoopback) {
    throw new Error("BETTER_AUTH_URL must use https in production.");
  }

  // Cloudflare's documented test secrets answer for hostname "example.com",
  // so the hostname pin only applies to real keys.
  const isTurnstileTestKey = /^[123]x0+AA$/.test(env.TURNSTILE_SECRET_KEY);

  const googleEnabled = Boolean(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
  );

  return betterAuth({
    appName: siteConfig.name,
    // Static: Better Auth never derives its URL (or email links) from a
    // request's Host / X-Forwarded-* headers.
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    // CSRF/origin checks and callback URLs accept only the app itself.
    trustedOrigins: [appOrigin],
    telemetry: { enabled: false },
    logger: { level: "warn", log: logAuthMessage },

    database: drizzleAdapter(db, {
      provider: "pg",
      schema: authSchema,
      transaction: true,
    }),

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_RULES.min,
      maxPasswordLength: PASSWORD_RULES.max,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_TTL,
      sendResetPassword: async ({ user, token }, request) => {
        // Not awaited: a known email must not answer slower than an unknown one.
        queueEmail(
          user.email,
          resetPasswordTemplate({
            locale: emailLocale(user, request?.headers),
            name: user.name,
            url: resetPasswordUrl(token),
            expiresInMinutes: RESET_PASSWORD_TTL / 60,
          }),
        );
      },
      // The page says "check your email" either way; this is that email.
      onExistingUserSignUp: async ({ user }, request) => {
        await notifyAccountExists(user, request?.headers ?? null);
      },
      onPasswordReset: async ({ user }, request) => {
        // Reset links and pending sign-in challenges for this user are all
        // spent: every verification row Better Auth keys by the user's id.
        await db
          .delete(authSchema.verification)
          .where(eq(authSchema.verification.value, user.id));
        await recordAuthEvent({
          type: "password_reset",
          userId: user.id,
          headers: request?.headers,
        });
        notifyPasswordChanged(user, "reset", request?.headers);
        await forgetAlertedDevices(user.id, request?.headers ?? null);
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      // A correct password on an unverified account re-sends the link.
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: VERIFY_EMAIL_TTL,
      // Better Auth's `url` carries the `callbackURL` the request sent (the
      // return path: sign-up, resend, unverified sign-in). Only that value is
      // taken from it, and `verifyEmailUrl` validates it again.
      sendVerificationEmail: async ({ user, token, url }, request) => {
        queueEmail(
          user.email,
          verifyEmailTemplate({
            locale: emailLocale(user, request?.headers),
            name: user.name,
            url: verifyEmailUrl(token, callbackFromVerificationUrl(url)),
            expiresInMinutes: VERIFY_EMAIL_TTL / 60,
          }),
        );
      },
      afterEmailVerification: async (user, request) => {
        await recordAuthEvent({
          type: "email_verified",
          userId: user.id,
          headers: request?.headers,
        });
        await confirmReferral(user);
      },
    },

    socialProviders: googleEnabled
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID ?? "",
            clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
            prompt: "select_account",
          },
        }
      : {},

    user: {
      // Off: the address moves only through `src/lib/auth/email-change.ts`
      // (security-plugin.ts refuses `/change-email` as well).
      changeEmail: { enabled: false },
      additionalFields: {
        avatarKey: {
          type: "string",
          required: false,
          input: false,
          returned: false,
        },
        // The chosen language (`src/i18n/config.ts`). Set at sign-up from
        // the request and by `setLocale`; never from a request body.
        locale: { type: "string", required: false, input: false },
      },
      deleteUser: {
        enabled: true,
        // Before, not after: an account must never be deleted while its
        // subscription keeps charging a card. When the provider cannot be
        // reached the account stays, and the user is told to try again.
        beforeDelete: async (user) => {
          try {
            await endSubscriptionForDeletedAccount(user.id);
          } catch (error) {
            log.error("[auth] failed to end the subscription", error);
            throw APIError.from("BAD_REQUEST", {
              code: "SUBSCRIPTION_NOT_ENDED",
              message: "The subscription could not be ended.",
            });
          }
        },
        afterDelete: async (user, request) => {
          await deleteAllUserAvatars(user.id).catch((error: unknown) => {
            log.error("[auth] failed to delete avatars", error);
          });
          await deleteAllUserAttachments(user.id).catch((error: unknown) => {
            log.error("[auth] failed to delete attachments", error);
          });
          if (connectionsEnabled()) {
            // Composio keeps the user's app credentials under our user id;
            // nothing here cascades to it.
            await deleteAllUserConnections(user.id).catch((error: unknown) => {
              log.error("[auth] failed to delete connections", error);
            });
          }
          await deleteWaitlistEntryOf(user.email).catch((error: unknown) => {
            log.error("[auth] failed to delete waitlist entry", error);
          });
          await recordAuthEvent({
            type: "account_deleted",
            headers: request?.headers,
          });
        },
      },
    },

    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      // Better Auth's own freshness check (account deletion without a
      // password, listing sessions). Passkey changes use `sudo.ts`.
      freshAge: 60 * 10,
      // Every request reads the session from Postgres, so revoking a session
      // takes effect immediately. No signed copy in a cookie.
      cookieCache: { enabled: false },
      additionalFields: {
        reauthenticatedAt: { type: "date", required: false, input: false },
      },
    },

    databaseHooks: {
      // Every way of signing in (password, passkey, a second factor, Google,
      // an email-verification sign-in) ends in creating a session, so this
      // is the one place a banned account is refused. It runs only after
      // the credentials checked out: a wrong password never learns that
      // the account is suspended.
      session: {
        create: {
          before: async (session) => {
            if (await isUserBanned(session.userId)) {
              throw accountSuspended();
            }
          },
          // A sign-in can pass the check above just before a ban commits
          // and insert its session just after the ban deleted the user's
          // sessions. Better Auth runs this after the session is committed,
          // so checking again here closes that window from the sign-in's
          // side (`banUser` deletes the sessions once more after its
          // commit, which closes it from the other). The throw makes the
          // sign-in fail: no cookie is set.
          after: async (session) => {
            if (await isUserBanned(session.userId)) {
              await db
                .delete(authSchema.session)
                .where(eq(authSchema.session.id, session.id));
              throw accountSuspended();
            }
            await describePerson(session.userId);
          },
        },
      },
      user: {
        create: {
          // Every way of creating an account (email sign-up, a first Google
          // sign-in) ends here: open sign-ups, or an address invited from
          // the waitlist. `/sign-up/email` is refused earlier too
          // (security-plugin.ts), the same way for every email.
          before: async (newUser, context) => {
            if (!(await mayCreateAccount(newUser.email))) {
              throw APIError.from("FORBIDDEN", {
                code: "SIGNUPS_CLOSED",
                message: SIGNUPS_CLOSED_MESSAGE,
              });
            }
            if (await isEmailDomainRefused(newUser.email)) {
              throw APIError.from("BAD_REQUEST", {
                code: "DISPOSABLE_EMAIL",
                message: "Use a permanent email address.",
              });
            }
            const headers = context?.request?.headers ?? context?.headers;
            // The same inbox under another spelling (`+tag`, Gmail's dots).
            // On `/sign-up/email` Better Auth turns this 403 into the
            // answer a new address gets, so nobody learns of the account;
            // a Google sign-in proved the inbox is theirs and is told.
            const holder = await accountOfMailbox(newUser.email);
            if (holder) {
              if (context?.path === "/sign-up/email") {
                await notifyAccountExists(holder, headers ?? null);
              }
              throw APIError.from("FORBIDDEN", {
                code: "ACCOUNT_EXISTS",
                message: "This mailbox already has an account.",
              });
            }
            // The language they signed up in: their emails (the
            // verification link is sent next) are written in it.
            return {
              data: {
                ...newUser,
                locale: headers ? localeOfRequest(headers) : DEFAULT_LOCALE,
              },
            };
          },
          after: async (user, context) => {
            const headers = context?.request?.headers ?? context?.headers;
            await recordAuthEvent({
              type: "sign_up",
              userId: user.id,
              headers,
            });
            await recordReferral(user, headers);
            const avatar = takePendingAvatar();
            if (avatar) {
              await setUserAvatar(user.id, avatar).catch((error: unknown) => {
                log.error("[auth] failed to store sign-up avatar", error);
              });
            }
          },
        },
      },
    },

    // Per client IP. A request without one (see client-ip.ts) skips these
    // instead of sharing a single bucket with every other such request.
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: perClientRules({
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 10 * 60, max: 5 },
        "/request-password-reset": { window: 10 * 60, max: 3 },
        "/reset-password": { window: 10 * 60, max: 5 },
        "/send-verification-email": { window: 10 * 60, max: 3 },
        "/change-password": { window: 10 * 60, max: 5 },
        "/delete-user": { window: 10 * 60, max: 5 },
        "/two-factor/*": { window: 60, max: 5 },
        "/passkey/verify-authentication": { window: 60, max: 10 },
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        // Every other endpoint: the default above. Must stay last (the
        // first matching pattern wins).
        "/**": { window: 60, max: 100 },
      }),
    },

    verification: {
      // Tokens are stored hashed: a database leak does not leak live links.
      storeIdentifier: "hashed",
    },

    advanced: {
      // Pinned on: Better Auth turns origin checks off when NODE_ENV=test,
      // which would let the test suite pass while missing CSRF regressions.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      cookiePrefix: "app",
      // Secure (and `__Secure-` prefixed) whenever the app is served over https.
      useSecureCookies: isHttps,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: "uuid" },
    },

    plugins: [
      captcha({
        provider: "cloudflare-turnstile",
        secretKey: env.TURNSTILE_SECRET_KEY,
        endpoints: [
          "/sign-up/email",
          "/sign-in/email",
          "/request-password-reset",
          "/send-verification-email",
        ],
        allowedHostnames: isTurnstileTestKey ? undefined : [appUrl.hostname],
      }),
      haveIBeenPwned({
        customPasswordCompromisedMessage:
          "This password appears in a known data breach. Choose a different one.",
      }),
      // Right after it: retries that check when the service fails.
      passwordCheckRetry(),
      twoFactor({
        issuer: siteConfig.name,
        backupCodeOptions: { amount: 10, length: 10 },
      }),
      passkey({
        rpID: appUrl.hostname,
        rpName: siteConfig.name,
        origin: appOrigin,
        // A passkey signs in on its own (no password, no second factor), so
        // it must prove who is holding it: the authenticator's PIN or
        // biometric (the UV flag). "required" both asks for it and makes
        // the plugin pass `requireUserVerification: true` to SimpleWebAuthn
        // for registration and sign-in, which refuses a response without
        // the flag. Passkeys registered before this without it no longer
        // sign in (docs/deployment.md).
        authenticatorSelection: { userVerification: "required" },
      }),
      lastLoginMethod({ cookieName: LAST_LOGIN_METHOD_COOKIE }),
      // After twoFactor (see security-plugin.ts), before nextCookies.
      appSecurity(),
      // Lets server actions set cookies through `auth.api`; must be last.
      nextCookies(),
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

/**
 * The Better Auth instance. Server-only: use it from server code, never
 * from a Client Component (use `@/lib/auth/client` there). Pages and route
 * handlers should not call it directly for the session; use
 * `@/lib/auth/session`.
 */
export function getAuth(): Auth {
  instance ??= createAuth();
  return instance;
}
