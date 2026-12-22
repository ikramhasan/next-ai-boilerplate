import { WEBHOOK_MAX_BODY_BYTES } from "@/lib/billing/limits";
import { acceptWebhook, type WebhookVerdict } from "@/lib/billing/webhook";
import { log } from "@/lib/log";

/*
 * Creem's webhook deliveries (AGENTS.md "Billing"). Not wrapped in
 * `withUser`: the caller is Creem, not a browser, and what authenticates a
 * delivery is its signature over the raw body (`acceptWebhook`). There is
 * no session, no cookie and no origin to check.
 *
 * The answer says only whether the delivery was taken: 200 once the event
 * is stored (Creem stops retrying), anything else and it comes again.
 */

const STATUS: Record<WebhookVerdict, number> = {
  accepted: 200,
  off: 404,
  "bad-signature": 401,
  "bad-body": 400,
};

function answer(status: number): Response {
  return Response.json(
    { received: status === 200 },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * The body as text, or null past `maxBytes`. Anyone can post here, so the
 * cap is enforced while reading, not after (a chunked body declares no
 * length).
 */
async function readCapped(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return null;
  }
  if (!request.body) {
    return "";
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request): Promise<Response> {
  const rawBody = await readCapped(request, WEBHOOK_MAX_BODY_BYTES);
  if (rawBody === null) {
    return answer(413);
  }
  try {
    const verdict = await acceptWebhook(
      rawBody,
      request.headers.get("creem-signature"),
    );
    return answer(STATUS[verdict]);
  } catch (error) {
    // The event could not be stored: let Creem deliver it again.
    log.error("[billing] webhook could not be stored", error);
    return answer(500);
  }
}
