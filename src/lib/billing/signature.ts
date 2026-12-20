import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Creem signs each webhook delivery: the `creem-signature` header is the
 * hex HMAC-SHA256 of the raw request body under the endpoint's secret.
 * Verified on the bytes as received, before anything is parsed.
 *
 * The signature covers no timestamp, so it does not stop a captured
 * delivery from being sent again later. That is harmless here by design:
 * an event only makes us fetch the subscription from Creem (`sync.ts`),
 * so a replay can only tell us what is true now.
 */

/** The signature Creem would send for this body. */
export function signWebhookBody(rawBody: string, secret: string): string {
  return createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

const HEX_SHA256 = /^[0-9a-f]{64}$/i;

/** Constant-time check of a delivery's `creem-signature` header. */
export function verifyWebhookSignature(
  rawBody: string,
  header: string | null,
  secret: string,
): boolean {
  if (!(header && HEX_SHA256.test(header))) {
    return false;
  }
  const expected = Buffer.from(signWebhookBody(rawBody, secret), "hex");
  const given = Buffer.from(header, "hex");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
