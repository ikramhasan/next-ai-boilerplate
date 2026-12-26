import { z } from "zod";
import { env } from "@/env";
import { localeOfRequest } from "@/i18n/config";
import { readAppSettings } from "@/lib/admin/enforcement";
import { clientLimitKey, resolveClientIp } from "@/lib/auth/client-ip";
import { isEmailDomainRefused } from "@/lib/auth/email-domains";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { forbiddenResponse, isSameOriginRequest } from "@/lib/auth/route";
import { jsonResponse as json } from "@/lib/auth/upload";
import { referralCodeOfCookies } from "@/lib/referrals/code";
import { waitlistEmailSchema } from "@/lib/waitlist/email";
import {
  WAITLIST_ATTEMPTS_PER_IP,
  WAITLIST_JOINS_GLOBAL,
  WAITLIST_JOINS_PER_IP,
} from "@/lib/waitlist/limits";
import { joinWaitlist } from "@/lib/waitlist/store";
import { verifyTurnstile } from "@/lib/waitlist/turnstile";

/*
 * Join the waitlist (AGENTS.md "Waitlist"): signed out, same origin, while
 * sign-ups are closed. A bounded body, a per-address limit on attempts,
 * the captcha, then per-address and global limits on joins.
 * The answer is the same whether the address is new, already waiting,
 * invited or has an account: it tells nobody who else is on the list, and
 * nothing is emailed (an address typed here is not proven to be the
 * visitor's). Errors are codes; the page puts them into words.
 */

const MAX_BODY_BYTES = 8 * 1024;

const bodySchema = z.object({
  email: waitlistEmailSchema,
  captcha: z.string().min(1).max(4096),
});

function rateLimited(retryAfter: number) {
  return json(
    429,
    { error: "rate_limited" },
    { "Retry-After": String(retryAfter) },
  );
}

/**
 * The JSON body, at most `MAX_BODY_BYTES`: the size is checked from
 * `Content-Length` before reading (Node stops at the declared length),
 * like `readMultipart`. Returns the fields, or the error response.
 */
async function readBody(
  request: Request,
): Promise<z.infer<typeof bodySchema> | Response> {
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (
    !Number.isFinite(declared) ||
    declared <= 0 ||
    declared > MAX_BODY_BYTES
  ) {
    return json(400, { error: "invalid_request" });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(await request.text());
  } catch {
    return json(400, { error: "invalid_request" });
  }
  const parsed = bodySchema.safeParse(raw);
  if (parsed.success) {
    return parsed.data;
  }
  const emailIssue = parsed.error.issues.some(
    (issue) => issue.path[0] === "email",
  );
  return json(400, { error: emailIssue ? "invalid_email" : "captcha_missing" });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return forbiddenResponse();
  }
  if ((await readAppSettings()).signupsEnabled) {
    return json(409, { error: "signups_open" });
  }
  const body = await readBody(request);
  if (body instanceof Response) {
    return body;
  }
  const ip = resolveClientIp(request.headers, env.TRUST_CLOUDFLARE_PROXY);
  const client = ip ? clientLimitKey(ip) : "unknown";
  const attempts = await consumeRateLimit(
    `waitlist:attempt:${client}`,
    WAITLIST_ATTEMPTS_PER_IP,
  );
  if (!attempts.allowed) {
    return rateLimited(attempts.retryAfter);
  }
  const captcha = await verifyTurnstile(body.captcha, ip);
  if (captcha === "unavailable") {
    return json(503, { error: "captcha_unavailable" });
  }
  if (captcha === "failed") {
    return json(400, { error: "captcha_failed" });
  }
  // Depends on the domain alone: says nothing about the address.
  if (await isEmailDomainRefused(body.email)) {
    return json(400, { error: "disposable_email" });
  }
  // Without a per-client address everyone shares one bucket (as Better
  // Auth's own limits do); the global window caps a flood either way.
  const perClient = await consumeRateLimit(
    `waitlist:ip:${client}`,
    WAITLIST_JOINS_PER_IP,
  );
  const global = perClient.allowed
    ? await consumeRateLimit("waitlist:all", WAITLIST_JOINS_GLOBAL)
    : perClient;
  if (!global.allowed) {
    return rateLimited(global.retryAfter);
  }
  await joinWaitlist({
    email: body.email,
    locale: localeOfRequest(request.headers),
    referralCode: referralCodeOfCookies(request.headers.get("cookie")),
  });
  return json(200, { ok: true });
}
