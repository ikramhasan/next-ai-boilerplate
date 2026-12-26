import { createHmac } from "node:crypto";
import { z } from "zod";
import { env } from "@/env";
import { clientLimitKey, resolveClientIp } from "@/lib/auth/client-ip";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { forbiddenResponse, isSameOriginRequest } from "@/lib/auth/route";
import { getCurrentUser } from "@/lib/auth/session";
import { jsonResponse as json } from "@/lib/auth/upload";
import { log } from "@/lib/log";
import {
  MAX_REPORT_NOTE_CHARS,
  REPORT_ATTEMPTS_PER_CLIENT,
  REPORT_ATTEMPTS_UNKNOWN,
  REPORTS_GLOBAL,
  REPORTS_PER_CLIENT,
  SHARE_REPORT_REASONS,
} from "@/lib/sharing/limits";
import { reportableShare, storeReport } from "@/lib/sharing/reports";
import { verifyTurnstile } from "@/lib/waitlist/turnstile";

/*
 * Report a public link (AGENTS.md "Sharing"). Anyone who can open it may,
 * signed out included, so this is not `withUser`: same origin, a bounded
 * body, a limit on attempts, the captcha, then per-client and global limits
 * on reports, like joining the waitlist. A share this visitor could not
 * report (missing, not public, taken down, their own) is one 404 whatever
 * the reason. Nothing about the reporter is stored with the report; the
 * limits count a keyed hash of their address. Errors are codes; the page
 * puts them into words.
 */

const MAX_BODY_BYTES = 8 * 1024;

const bodySchema = z.object({
  reason: z.enum(SHARE_REPORT_REASONS),
  note: z
    .string()
    .trim()
    .max(MAX_REPORT_NOTE_CHARS)
    // Postgres text holds no NUL.
    .refine((value) => !value.includes("\0"))
    .transform((value) => value || null)
    .nullish(),
  captcha: z.string().min(1).max(4096),
});

async function readBody(
  request: Request,
): Promise<z.infer<typeof bodySchema> | null> {
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!(declared > 0 && declared <= MAX_BODY_BYTES)) {
    return null;
  }
  try {
    return bodySchema.parse(JSON.parse(await request.text()));
  } catch {
    return null;
  }
}

/** The client in the counters' keys: never its address itself. */
function clientKey(ip: string): string {
  return createHmac("sha256", env.BETTER_AUTH_SECRET)
    .update(`share-report:${ip}`)
    .digest("base64url");
}

function rateLimited(retryAfter: number): Response {
  return json(
    429,
    { error: "rate_limited" },
    { "Retry-After": String(retryAfter) },
  );
}

async function report(request: Request, shareId: string): Promise<Response> {
  const body = await readBody(request);
  if (!body) {
    return json(400, { error: "invalid_request" });
  }
  const ip = resolveClientIp(request.headers, env.TRUST_CLOUDFLARE_PROXY);
  // Without a client address nobody can be told apart: one person's few
  // would use up everybody's, so larger limits for all of them hold alone.
  const client = ip === null ? null : clientKey(clientLimitKey(ip));
  const attempts = client
    ? await consumeRateLimit(
        `share-report:attempt:${client}`,
        REPORT_ATTEMPTS_PER_CLIENT,
      )
    : await consumeRateLimit(
        "share-report:attempt:unknown",
        REPORT_ATTEMPTS_UNKNOWN,
      );
  if (!attempts.allowed) {
    return rateLimited(attempts.retryAfter);
  }
  const captcha = await verifyTurnstile(body.captcha, ip);
  if (captcha !== "passed") {
    return captcha === "failed"
      ? json(400, { error: "captcha_failed" })
      : json(503, { error: "captcha_unavailable" });
  }
  const perClient = client
    ? await consumeRateLimit(
        `share-report:client:${client}`,
        REPORTS_PER_CLIENT,
      )
    : null;
  if (perClient && !perClient.allowed) {
    return rateLimited(perClient.retryAfter);
  }
  const share = await reportableShare(shareId, await getCurrentUser());
  if (!share) {
    return json(404, { error: "not_found" });
  }
  // Only now: reports of nothing must not use up everybody's.
  const all = await consumeRateLimit("share-report:all", REPORTS_GLOBAL);
  if (!all.allowed) {
    return rateLimited(all.retryAfter);
  }
  await storeReport(share, { reason: body.reason, note: body.note ?? null });
  return json(200, { ok: true });
}

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/share/[shareId]/report">,
): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return forbiddenResponse();
  }
  try {
    return await report(request, (await params).shareId);
  } catch (error) {
    log.error("[api] unhandled error", error);
    return json(500, { error: "server_error" });
  }
}
