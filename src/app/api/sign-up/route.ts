import { z } from "zod";
import { env } from "@/env";
import { LOCALE_COOKIE, type Locale, localeOfRequest } from "@/i18n/config";
import { type MessageKey, messageKey } from "@/i18n/keys";
import { getAuth } from "@/lib/auth/auth";
import { withPendingAvatar } from "@/lib/auth/avatar";
import {
  clientLimitKey,
  resolveClientIp,
  withTrustedClientIp,
} from "@/lib/auth/client-ip";
import { PASSWORD_RULES } from "@/lib/auth/config";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { returnPathFrom } from "@/lib/auth/return-path";
import { forbiddenResponse, isSameOriginRequest } from "@/lib/auth/route";
import { nameSchema } from "@/lib/auth/security-plugin";
import {
  jsonResponse as json,
  MAX_PHOTO_FORM_BYTES,
  readMultipart,
  readPhoto,
  translate,
} from "@/lib/auth/upload";
import { log } from "@/lib/log";
import {
  normalizeReferralCode,
  REFERRAL_COOKIE,
  referralCodeOfCookies,
} from "@/lib/referrals/code";
import { lookUpReferrer } from "@/lib/referrals/store";
import { mayCreateAccount } from "@/lib/waitlist/store";

/*
 * Sign-up with an optional photo, as one captcha-gated request.
 *
 * The photo is validated and re-encoded in memory before anything else
 * happens, then Better Auth's sign-up runs (captcha, Have I Been Pwned,
 * rate limits, all inside `auth.handler`). Only if that creates a new user
 * does the `user.create.after` hook store the photo under the new user's id.
 * Nobody can upload a file without also passing the captcha and creating an
 * account, and the response is identical whether or not the email was
 * already registered.
 *
 * Errors carry a stable `error` code and a `message` in the requester's
 * language (`localeOfRequest`: the language the sign-up page is shown in).
 */

/**
 * Sign-ups with a photo from one client address: decoding one costs seconds
 * of a processor, and comes before the captcha is checked.
 */
const PHOTOS_PER_IP = { window: 10 * 60, max: 20 } as const;

// Issue messages are message keys, translated in `parseFields`.
const fieldsSchema = z.object({
  name: nameSchema,
  email: z
    .email(messageKey("auth.errors.invalidEmail"))
    .max(254, messageKey("auth.errors.invalidEmail")),
  password: z
    .string()
    .min(PASSWORD_RULES.min, messageKey("auth.errors.passwordTooShort"))
    .max(PASSWORD_RULES.max, messageKey("auth.errors.passwordTooLong")),
  captcha: z
    .string()
    .min(1, messageKey("auth.errors.captchaMissing"))
    .max(4096),
});

/** The arguments the messages above may use. */
const RULE_VALUES = { min: PASSWORD_RULES.min, max: PASSWORD_RULES.max };

type Fields = z.infer<typeof fieldsSchema> & {
  /** Where to land after confirming and signing in; null for none. */
  next: string | null;
};

/**
 * Better Auth codes a user can act on, the field each belongs to, and its
 * message (none: Better Auth's own, already in the requester's language,
 * see `checkInput` in security-plugin.ts).
 */
const ACTIONABLE_CODES: Record<
  string,
  { field: string; message?: MessageKey }
> = {
  PASSWORD_COMPROMISED: {
    field: "password",
    message: messageKey("auth.errors.passwordCompromised"),
  },
  PASSWORD_TOO_SHORT: {
    field: "password",
    message: messageKey("auth.errors.passwordTooShort"),
  },
  PASSWORD_TOO_LONG: {
    field: "password",
    message: messageKey("auth.errors.passwordTooLong"),
  },
  INVALID_EMAIL: {
    field: "email",
    message: messageKey("auth.errors.invalidEmail"),
  },
  DISPOSABLE_EMAIL: {
    field: "email",
    message: messageKey("auth.errors.disposableEmail"),
  },
  INVALID_NAME: { field: "name" },
  VERIFICATION_FAILED: {
    field: "captcha",
    message: messageKey("auth.errors.captchaFailed"),
  },
  MISSING_RESPONSE: {
    field: "captcha",
    message: messageKey("auth.errors.captchaMissing"),
  },
};

function serverError(locale: Locale) {
  return json(500, {
    error: "server_error",
    message: translate(locale, messageKey("auth.errors.generic")),
  });
}

function rateLimited(locale: Locale, retryAfter: string) {
  return json(
    429,
    {
      error: "rate_limited",
      message: translate(locale, messageKey("auth.server.tooManyAttempts")),
    },
    { "Retry-After": retryAfter },
  );
}

/** Whether this address may have another photo decoded; else the refusal. */
async function photoRefusal(
  request: Request,
  form: FormData,
  locale: Locale,
): Promise<Response | null> {
  const ip = resolveClientIp(request.headers, env.TRUST_CLOUDFLARE_PROXY);
  // Without a per-client address there is no limit, like the sign-in ones.
  if (!(ip && form.get("photo") instanceof File)) {
    return null;
  }
  const limit = await consumeRateLimit(
    `sign-up-photo:${clientLimitKey(ip)}`,
    PHOTOS_PER_IP,
  );
  return limit.allowed ? null : rateLimited(locale, String(limit.retryAfter));
}

function parseFields(form: FormData, locale: Locale): Fields | Response {
  const parsed = fieldsSchema.safeParse({
    name: form.get("name"),
    email: form.get("email"),
    password: form.get("password"),
    captcha: form.get("captcha"),
  });
  if (parsed.success) {
    // Never a reason to refuse the sign-up: an invalid value is dropped.
    return { ...parsed.data, next: returnPathFrom(form.get("next")) };
  }
  const issue = parsed.error.issues[0];
  return json(400, {
    error: "invalid_input",
    field: issue?.path[0] ?? null,
    message: translate(
      locale,
      (issue?.message as MessageKey | undefined) ??
        messageKey("auth.server.checkForm"),
      RULE_VALUES,
    ),
  });
}

/** Run Better Auth's own sign-up endpoint, with all its protections. */
function callBetterAuth(
  request: Request,
  fields: Fields,
  locale: Locale,
  referralCode: string | null,
): Promise<Response> {
  const headers = withTrustedClientIp(
    request.headers,
    env.TRUST_CLOUDFLARE_PROXY,
  );
  headers.set("content-type", "application/json");
  headers.set("x-captcha-response", fields.captcha);
  headers.delete("content-length");
  // No session cookie reaches the sign-up, only the language (the new
  // account, and the confirmation email sent next, take the one this page
  // was shown in) and the invite code (`recordReferral`).
  headers.set(
    "cookie",
    [
      `${LOCALE_COOKIE}=${locale}`,
      ...(referralCode ? [`${REFERRAL_COOKIE}=${referralCode}`] : []),
    ].join("; "),
  );
  return getAuth().handler(
    new Request(new URL("/api/auth/sign-up/email", env.BETTER_AUTH_URL), {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: fields.name,
        email: fields.email,
        password: fields.password,
        // Better Auth hands it to `sendVerificationEmail` in the link it
        // builds; `auth.ts` validates it again into our own link.
        ...(fields.next ? { callbackURL: fields.next } : {}),
      }),
    }),
  );
}

/** Map Better Auth's answer to ours, without account-existence hints. */
async function toClientResponse(
  response: Response,
  locale: Locale,
): Promise<Response> {
  if (response.ok) {
    // Same body for a new and an already-registered email.
    return json(200, { ok: true });
  }
  const body = (await response.json().catch(() => null)) as {
    code?: string;
    message?: string;
  } | null;
  const code = body?.code ?? "";
  if (response.status === 429 || code === "TOO_MANY_REQUESTS") {
    return rateLimited(locale, response.headers.get("x-retry-after") ?? "60");
  }
  if (code === "SIGNUPS_CLOSED") {
    return signupsClosed(locale);
  }
  const actionable = ACTIONABLE_CODES[code];
  if (actionable) {
    return json(400, {
      error: code.toLowerCase(),
      field: actionable.field,
      message: actionable.message
        ? translate(locale, actionable.message, RULE_VALUES)
        : (body?.message ??
          translate(locale, messageKey("auth.server.checkForm"))),
    });
  }
  log.error(
    "[sign-up] unexpected response",
    response.status,
    code,
    body?.message ?? "",
  );
  return serverError(locale);
}

function signupsClosed(locale: Locale) {
  return json(403, {
    error: "signups_closed",
    message: translate(locale, messageKey("auth.errors.signupsClosed")),
  });
}

/**
 * The invite code this sign-up counts for: the one typed, which must be
 * someone's (a typo is worth fixing before the account exists), else the
 * one an invite link left in the browser.
 */
async function readReferralCode(
  request: Request,
  form: FormData,
  locale: Locale,
): Promise<string | null | Response> {
  const typed = form.get("code");
  if (typeof typed !== "string" || typed.trim() === "") {
    return referralCodeOfCookies(request.headers.get("cookie"));
  }
  if (await lookUpReferrer(typed, request.headers)) {
    return normalizeReferralCode(typed);
  }
  return json(400, {
    error: "invalid_invite_code",
    field: "code",
    message: translate(locale, messageKey("auth.errors.invalidInviteCode")),
  });
}

async function signUp(request: Request, locale: Locale): Promise<Response> {
  const form = await readMultipart(request, MAX_PHOTO_FORM_BYTES, locale);
  if (form instanceof Response) {
    return form;
  }
  const fields = parseFields(form, locale);
  if (fields instanceof Response) {
    return fields;
  }
  const refused = await photoRefusal(request, form, locale);
  if (refused) {
    return refused;
  }
  const referralCode = await readReferralCode(request, form, locale);
  if (referralCode instanceof Response) {
    return referralCode;
  }
  // Closed sign-ups let only addresses invited from the waitlist through.
  // The refusal itself comes from Better Auth (security-plugin.ts), after
  // its captcha check, so nobody can test addresses for an invitation
  // without solving a captcha each time; here an address that may not
  // sign up only skips the photo.
  const avatar = (await mayCreateAccount(fields.email))
    ? await readPhoto(form, { required: false, locale })
    : null;
  if (avatar instanceof Response) {
    return avatar;
  }
  const response = await withPendingAvatar(avatar, () =>
    callBetterAuth(request, fields, locale, referralCode),
  );
  return toClientResponse(response, locale);
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return forbiddenResponse();
  }
  const locale = localeOfRequest(request.headers);
  try {
    // Better Auth's sign-up pads its own response time (security-plugin.ts),
    // so a new and an existing email take the same time.
    return await signUp(request, locale);
  } catch (error) {
    log.error("[sign-up] error", error);
    return serverError(locale);
  }
}
