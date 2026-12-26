import { isIP } from "node:net";
import { log } from "@/lib/log";
import { PEER_IP_HEADER } from "@/request-guard/guard";

/**
 * The one header Better Auth reads the client IP from
 * (`advanced.ipAddress.ipAddressHeaders`). Only our own code sets it: every
 * entry point strips whatever the client sent and sets it again from a source
 * we trust, so `X-Forwarded-For` and friends can never pick the rate-limit
 * bucket. Absent means "no per-client key": the per-IP limits are skipped
 * for that request (`perClientRule` in `auth.ts`) rather than shared by
 * everyone, and the per-email limits and the captcha still apply.
 */
export const CLIENT_IP_HEADER = "x-app-client-ip";

function validIp(value: string | null | undefined): string | null {
  const ip = value?.trim().toLowerCase();
  return ip && isIP(ip) !== 0 ? ip : null;
}

function ipv4Octets(ip: string): number[] | null {
  if (isIP(ip) !== 4) {
    return null;
  }
  return ip.split(".").map(Number);
}

/**
 * Whether an address the server sees as its TCP peer can stand for one
 * client: a globally routable address. Loopback, private, link-local, CGNAT
 * and unique-local addresses are where proxies, tunnels and Docker's
 * port forwarding connect from, so they may carry many clients at once;
 * keying a limit on them would put everyone in one bucket.
 */
export function isPerClientAddress(ip: string): boolean {
  const octets = ipv4Octets(ip);
  if (octets) {
    const [a = 0, b = 0] = octets;
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (isIP(ip) !== 6) {
    return false;
  }
  const first = Number.parseInt(ip.split(":")[0] || "0", 16);
  // ::, ::1 and other addresses starting with zeros; fc00::/7 unique-local;
  // fe80::/10 link-local; ff00::/8 multicast.
  return !(
    first === 0 ||
    (first & 0xfe00) === 0xfc00 ||
    (first & 0xffc0) === 0xfe80 ||
    (first & 0xff00) === 0xff00
  );
}

/**
 * The client's IP address, or null when no trustworthy per-client address
 * is known.
 *
 * - Behind Cloudflare (`TRUST_CLOUDFLARE_PROXY=true`): `CF-Connecting-IP`,
 *   which Cloudflare overwrites on every request.
 * - Otherwise, or for a request that did not come through Cloudflare: the
 *   TCP peer address, which the request guard (`src/request-guard/`) writes
 *   into `x-app-peer-ip` (a client-sent copy never survives it), when it is a
 *   globally routable address.
 *
 * `X-Forwarded-For` and the like are never read: Next.js passes a
 * client-sent value through as is.
 */
export function resolveClientIp(
  headers: Headers,
  trustCloudflare: boolean | undefined,
): string | null {
  if (trustCloudflare === true) {
    const viaCloudflare = validIp(headers.get("cf-connecting-ip"));
    if (viaCloudflare) {
      return viaCloudflare;
    }
  }
  const peer = validIp(headers.get(PEER_IP_HEADER));
  return peer && isPerClientAddress(peer) ? peer : null;
}

/**
 * What a per-client limit counts by. An IPv6 customer holds a whole /64 and
 * picks any address in it, so all of those are one client (as in Better
 * Auth's own limits). Only for the keys of limits: elsewhere the address is
 * the address.
 */
export function clientLimitKey(ip: string): string {
  if (isIP(ip) !== 6) {
    return ip;
  }
  const [head = "", tail] = ip.split("%", 1)[0]?.split("::") ?? [];
  const before = head.split(":").filter(Boolean);
  const after = (tail ?? "").split(":").filter(Boolean);
  // An IPv4 address at the end stands for two groups.
  const size = before.length + after.length + (ip.includes(".") ? 1 : 0);
  const groups = [
    ...before,
    ...(tail === undefined ? [] : Array<string>(8 - size).fill("0")),
    ...after,
  ]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16));
  // Addresses that stand for others (`::ffff:192.0.2.1`) are not a network.
  return groups.every((group) => group === "0")
    ? ip
    : `${groups.join(":")}::/64`;
}

const MISCONFIGURATION_LOG_INTERVAL_MS = 10 * 60 * 1000;
let misconfigurationLoggedAt = Number.NEGATIVE_INFINITY;

/**
 * Cloudflare's headers on a request while `TRUST_CLOUDFLARE_PROXY` is off:
 * most likely the app is behind Cloudflare and the setting is wrong, so
 * every visitor arrives from the tunnel's address and gets no per-IP limit.
 * Safe (nobody shares a bucket), but say so, at most every ten minutes. A
 * client can send the headers itself; all it gets is this log line.
 */
function warnIfBehindCloudflare(headers: Headers) {
  if (!(headers.has("cf-ray") && headers.has("cf-connecting-ip"))) {
    return;
  }
  const now = Date.now();
  if (now - misconfigurationLoggedAt < MISCONFIGURATION_LOG_INTERVAL_MS) {
    return;
  }
  misconfigurationLoggedAt = now;
  log.warn(
    "[auth] requests carry Cloudflare headers but TRUST_CLOUDFLARE_PROXY=false: per-IP rate limits are off for them. Set TRUST_CLOUDFLARE_PROXY=true if every request comes through Cloudflare (docs/deployment.md, section 4).",
  );
}

/** A copy of `headers` whose client-IP header comes only from us. */
export function withTrustedClientIp(
  headers: Headers,
  trustCloudflare: boolean | undefined,
): Headers {
  if (trustCloudflare !== true) {
    warnIfBehindCloudflare(headers);
  }
  const result = new Headers(headers);
  result.delete(CLIENT_IP_HEADER);
  const ip = resolveClientIp(headers, trustCloudflare);
  if (ip) {
    result.set(CLIENT_IP_HEADER, ip);
  }
  return result;
}
