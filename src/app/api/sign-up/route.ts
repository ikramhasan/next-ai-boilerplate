import { z } from "zod";
import { env } from "@/env";
import {
  readAppSettings,
  SIGNUPS_CLOSED_MESSAGE,
} from "@/lib/admin/enforcement";
import { getAuth } from "@/lib/auth/auth";
import { withPendingAvatar } from "@/lib/auth/avatar";
import { withTrustedClientIp } from "@/lib/auth/client-ip";
import { PASSWORD_RULES } from "@/lib/auth/config";
import { forbiddenResponse, isSameOriginRequest } from "@/lib/auth/route";
import { nameSchema } from "@/lib/auth/security-plugin";
import {
  jsonResponse as json,
  MAX_PHOTO_FORM_BYTES,
  readMultipart,
  readPhoto,
} from "@/lib/auth/upload";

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
 */

const fieldsSchema = z.object({
  name: nameSchema,
  email: z.email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(PASSWORD_RULES.min, `Use at least ${PASSWORD_RULES.min} characters.`)
    .max(PASSWORD_RULES.max, `Use ${PASSWORD_RULES.max} characters or fewer.`),
  captcha: z.string().min(1, "Complete the human check first.").max(4096),
});

type Fields = z.infer<typeof fieldsSchema>;

/** Better Auth codes a user can act on, and the field each belongs to. */
const ACTIONABLE_CODES: Record<string, { field: string; message?: string }> = {
  PASSWORD_COMPROMISED: { field: "password" },
  PASSWORD_TOO_SHORT: { field: "password" },
  PASSWORD_TOO_LONG: { field: "password" },
  INVALID_EMAIL: { field: "email" },
  INVALID_NAME: { field: "name" },
  VERIFICATION_FAILED: {
    field: "captcha",
    message: "The human check failed. Try again.",
  },
  MISSING_RESPONSE: {
    field: "captcha",
    message: "Complete the human check first.",
  },
};

function serverError() {
  return json(500, {
    error: "server_error",
    message: "Something went wrong. Try again.",
  });
}

function parseFields(form: FormData): Fields | Response {
  const parsed = fieldsSchema.safeParse({
    name: form.get("name"),
    email: form.get("email"),
    password: form.get("password"),
    captcha: form.get("captcha"),
  });
  if (parsed.success) {
    return parsed.data;
  }
  const issue = parsed.error.issues[0];
  return json(400, {
    error: "invalid_input",
    field: issue?.path[0] ?? null,
    message: issue?.message ?? "Check the form and try again.",
  });
}

/** Run Better Auth's own sign-up endpoint, with all its protections. */
function callBetterAuth(request: Request, fields: Fields): Promise<Response> {
  const headers = withTrustedClientIp(
    request.headers,
    env.TRUST_CLOUDFLARE_PROXY,
  );
  headers.set("content-type", "application/json");
  headers.set("x-captcha-response", fields.captcha);
  headers.delete("content-length");
  headers.delete("cookie");
  return getAuth().handler(
    new Request(new URL("/api/auth/sign-up/email", env.BETTER_AUTH_URL), {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: fields.name,
        email: fields.email,
        password: fields.password,
      }),
    }),
  );
}

/** Map Better Auth's answer to ours, without account-existence hints. */
async function toClientResponse(response: Response): Promise<Response> {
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
    return json(
      429,
      { error: "rate_limited", message: "Too many attempts. Try again later." },
      { "Retry-After": response.headers.get("x-retry-after") ?? "60" },
    );
  }
  if (code === "SIGNUPS_CLOSED") {
    return signupsClosed();
  }
  const actionable = ACTIONABLE_CODES[code];
  if (actionable) {
    return json(400, {
      error: code.toLowerCase(),
      field: actionable.field,
      message:
        actionable.message ?? body?.message ?? "Check the form and try again.",
    });
  }
  console.error("[sign-up] unexpected response", response.status, code);
  return serverError();
}

function signupsClosed() {
  return json(403, {
    error: "signups_closed",
    message: SIGNUPS_CLOSED_MESSAGE,
  });
}

async function signUp(request: Request): Promise<Response> {
  // Before the body is read: a closed sign-up costs nothing to refuse.
  // Better Auth refuses too (security-plugin.ts, the user-create hook).
  if (!(await readAppSettings()).signupsEnabled) {
    return signupsClosed();
  }
  const form = await readMultipart(request, MAX_PHOTO_FORM_BYTES);
  if (form instanceof Response) {
    return form;
  }
  const fields = parseFields(form);
  if (fields instanceof Response) {
    return fields;
  }
  const avatar = await readPhoto(form, { required: false });
  if (avatar instanceof Response) {
    return avatar;
  }
  const response = await withPendingAvatar(avatar, () =>
    callBetterAuth(request, fields),
  );
  return toClientResponse(response);
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return forbiddenResponse();
  }
  try {
    // Better Auth's sign-up pads its own response time (security-plugin.ts),
    // so a new and an existing email take the same time.
    return await signUp(request);
  } catch (error) {
    console.error("[sign-up] error", error);
    return serverError();
  }
}
