import "server-only";
import { env } from "@/env";

/*
 * Server-side check of a Turnstile token, for the one captcha-gated
 * request that is not Better Auth's (joining the waitlist). Better Auth's
 * `captcha` plugin checks its own endpoints the same way (`auth.ts`): the
 * token must be valid, unused, and issued for our hostname. Cloudflare's
 * documented test secrets answer for "example.com", so the hostname is
 * only pinned for real keys.
 */

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 10_000;

export type CaptchaResult = "passed" | "failed" | "unavailable";

export async function verifyTurnstile(
  token: string,
  remoteIp: string | null,
): Promise<CaptchaResult> {
  const secret = env.TURNSTILE_SECRET_KEY;
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) {
    body.set("remoteip", remoteIp);
  }
  let result: { success?: unknown; hostname?: unknown };
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      return "unavailable";
    }
    result = (await response.json()) as typeof result;
  } catch {
    return "unavailable";
  }
  if (result.success !== true) {
    return "failed";
  }
  const isTestKey = /^[123]x0+AA$/.test(secret);
  if (!isTestKey && result.hostname !== new URL(env.BETTER_AUTH_URL).hostname) {
    return "failed";
  }
  return "passed";
}
