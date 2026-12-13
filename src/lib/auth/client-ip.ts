import { isIP } from "node:net";

/**
 * The one header Better Auth reads the client IP from
 * (`advanced.ipAddress.ipAddressHeaders`). Only our own code sets it: every
 * entry point strips whatever the client sent and sets it again from a source
 * we trust, so `X-Forwarded-For` and friends can never pick the rate-limit
 * bucket.
 */
export const CLIENT_IP_HEADER = "x-app-client-ip";

/**
 * The client's IP address, or null when we cannot know it.
 *
 * Behind Cloudflare (`TRUST_CLOUDFLARE_PROXY=true`) that is
 * `CF-Connecting-IP`, which Cloudflare overwrites on every request. Without
 * it there is no trustworthy source: Next.js keeps a client-sent
 * `X-Forwarded-For` as is, so we return null and Better Auth falls back to
 * one shared bucket per endpoint (spoofing a header cannot reset a limit).
 */
export function resolveClientIp(
  headers: Headers,
  trustCloudflare: boolean,
): string | null {
  if (!trustCloudflare) {
    return null;
  }
  const value = headers.get("cf-connecting-ip")?.trim();
  return value && isIP(value) !== 0 ? value : null;
}

/** A copy of `headers` whose client-IP header comes only from us. */
export function withTrustedClientIp(
  headers: Headers,
  trustCloudflare: boolean,
): Headers {
  const result = new Headers(headers);
  result.delete(CLIENT_IP_HEADER);
  const ip = resolveClientIp(headers, trustCloudflare);
  if (ip) {
    result.set(CLIENT_IP_HEADER, ip);
  }
  return result;
}
