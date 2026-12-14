import { env } from "@/env";
import { getAuth } from "@/lib/auth/auth";
import { withTrustedClientIp } from "@/lib/auth/client-ip";
import { clientGoneResponse, isClientAbort } from "@/lib/http/client-abort";

/*
 * Better Auth's HTTP endpoints, behind three extra guards:
 *
 * 1. An allowlist. Only the endpoints the app's own pages call are
 *    reachable; everything else Better Auth or a plugin registers is a 404.
 *    Sign-up is not here: it goes through `/api/sign-up` (photo + captcha).
 * 2. The client IP header is recomputed from a trusted source, so a spoofed
 *    `X-Forwarded-For` cannot pick a fresh rate-limit bucket.
 * 3. A body-size cap. (Timing floors for the endpoints that could reveal
 *    whether an account exists live in `security-plugin.ts`, after the
 *    captcha check, so Cloudflare's latency cannot skew them.)
 */

const BASE_PATH = "/api/auth";

const ALLOWED: Record<string, readonly string[]> = {
  GET: [
    "/get-session",
    "/verify-email",
    "/passkey/generate-register-options",
    "/passkey/generate-authenticate-options",
    "/passkey/list-user-passkeys",
    // OAuth callback, and the page Better Auth sends OAuth failures to.
    ...(env.GOOGLE_CLIENT_ID ? ["/callback/google", "/error"] : []),
  ],
  POST: [
    "/sign-in/email",
    "/sign-out",
    "/send-verification-email",
    "/request-password-reset",
    "/reset-password",
    "/change-password",
    "/update-user",
    "/delete-user",
    "/two-factor/enable",
    "/two-factor/disable",
    "/two-factor/verify-totp",
    "/two-factor/verify-backup-code",
    "/two-factor/generate-backup-codes",
    "/passkey/generate-authenticate-options",
    "/passkey/verify-registration",
    "/passkey/verify-authentication",
    "/passkey/delete-passkey",
    "/passkey/update-passkey",
    ...(env.GOOGLE_CLIENT_ID ? ["/sign-in/social", "/callback/google"] : []),
  ],
};

/** Passkey responses are the largest bodies, at a few kilobytes. */
const MAX_BODY_BYTES = 32 * 1024;

function notFound(): Response {
  return Response.json(
    { error: "not_found" },
    { status: 404, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * The request's body, capped, or a response to send instead. Every body
 * these endpoints take is a few hundred bytes of JSON: anything large (or of
 * unknown size) is refused before anyone reads it. The body is read here
 * rather than streamed into Better Auth, so a client that disconnects
 * mid-request is recognised as such and answered quietly, instead of
 * surfacing inside Better Auth's router as a logged 500.
 */
async function readSmallBody(
  request: Request,
): Promise<ArrayBuffer | null | Response> {
  if (request.method === "GET" || request.method === "HEAD") {
    return null;
  }
  const length = request.headers.get("content-length");
  const declared = length === null ? Number.NaN : Number(length);
  if (!Number.isFinite(declared) || declared > MAX_BODY_BYTES) {
    return Response.json(
      { code: "PAYLOAD_TOO_LARGE", message: "Request body too large." },
      { status: 413, headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    return await request.arrayBuffer();
  } catch (error) {
    if (isClientAbort(request, error)) {
      return clientGoneResponse();
    }
    throw error;
  }
}

async function handle(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  const path = pathname.startsWith(BASE_PATH)
    ? pathname.slice(BASE_PATH.length).replace(/\/+$/, "")
    : "";
  if (!ALLOWED[request.method]?.includes(path)) {
    return notFound();
  }
  const body = await readSmallBody(request);
  if (body instanceof Response) {
    return body;
  }
  const forwarded = new Request(request.url, {
    method: request.method,
    headers: withTrustedClientIp(request.headers, env.TRUST_CLOUDFLARE_PROXY),
    body,
    signal: request.signal,
  });
  try {
    return await getAuth().handler(forwarded);
  } catch (error) {
    console.error("[auth] handler error", error);
    return Response.json(
      { code: "SERVER_ERROR", message: "Something went wrong." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export { handle as GET, handle as POST };
