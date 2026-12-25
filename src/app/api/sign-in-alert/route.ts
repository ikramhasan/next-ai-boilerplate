import { z } from "zod";
import { env } from "@/env";
import { withTrustedClientIp } from "@/lib/auth/client-ip";
import { forbiddenResponse, isSameOriginRequest } from "@/lib/auth/route";
import { endSignInAlert } from "@/lib/auth/sign-in-devices";
import { jsonResponse as json } from "@/lib/auth/upload";
import { log } from "@/lib/log";

/*
 * "Sign out" on the page a new sign-in email links to (AGENTS.md "Sign-in
 * alerts"). Not wrapped in `withUser`: the owner may read the email where
 * they are signed out. The token, which we signed, is the authority, and
 * signing out the devices it names is all it can do.
 */

const MAX_BODY_BYTES = 1024;

const bodySchema = z.object({ token: z.string().max(200) }).strict();

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return forbiddenResponse();
  }
  const declared = Number(request.headers.get("content-length") ?? Number.NaN);
  if (!(declared > 0 && declared <= MAX_BODY_BYTES)) {
    return json(400, { error: "invalid_request" });
  }
  const body: unknown = await request.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return json(400, { error: "invalid_request" });
  }
  try {
    const ended = await endSignInAlert(
      parsed.data.token,
      withTrustedClientIp(request.headers, env.TRUST_CLOUDFLARE_PROXY),
    );
    return ended ? json(200, { ok: true }) : json(404, { error: "not_found" });
  } catch (error) {
    log.error("[auth] failed to sign out a device from an email", error);
    return json(500, { error: "server_error" });
  }
}
