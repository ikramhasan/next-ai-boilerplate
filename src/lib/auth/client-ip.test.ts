import { describe, expect, it, vi } from "vitest";
import {
  CLIENT_IP_HEADER,
  clientLimitKey,
  isPerClientAddress,
  resolveClientIp,
  withTrustedClientIp,
} from "@/lib/auth/client-ip";
import { PEER_IP_HEADER } from "@/request-guard/guard";

/** What a client can send, plus the peer address the request guard set. */
function request(peer: string | null, extra: Record<string, string> = {}) {
  return new Headers({
    "x-forwarded-for": "203.0.113.9",
    "x-real-ip": "203.0.113.10",
    [CLIENT_IP_HEADER]: "203.0.113.11",
    ...(peer ? { [PEER_IP_HEADER]: peer } : {}),
    ...extra,
  });
}

describe("clientLimitKey", () => {
  it("counts a whole IPv6 /64 as one client", () => {
    for (const ip of [
      "2001:db8:1:2::1",
      "2001:db8:1:2:aaaa:bbbb:cccc:dddd",
      "2001:0db8:0001:0002::",
    ]) {
      expect(clientLimitKey(ip)).toBe("2001:db8:1:2::/64");
    }
    expect(clientLimitKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(clientLimitKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  });

  it("leaves IPv4 alone, written as IPv6 too", () => {
    expect(clientLimitKey("203.0.113.7")).toBe("203.0.113.7");
    expect(clientLimitKey("::ffff:203.0.113.7")).toBe("::ffff:203.0.113.7");
  });
});

describe("client IP", () => {
  it("uses the TCP peer when not behind Cloudflare", () => {
    expect(resolveClientIp(request("198.51.100.4"), false)).toBe(
      "198.51.100.4",
    );
    expect(resolveClientIp(request("2001:db8:1::5"), undefined)).toBe(
      "2001:db8:1::5",
    );
    expect(
      withTrustedClientIp(request("198.51.100.4"), false).get(CLIENT_IP_HEADER),
    ).toBe("198.51.100.4");
  });

  it("never trusts a client-sent header to pick the bucket", () => {
    // No peer: only the client's own headers, which are all ignored.
    const spoofed = request(null, { "cf-connecting-ip": "198.51.100.7" });
    expect(resolveClientIp(spoofed, false)).toBeNull();
    expect(
      withTrustedClientIp(spoofed, false).get(CLIENT_IP_HEADER),
    ).toBeNull();
    // CF-Connecting-IP counts only when Cloudflare is trusted.
    expect(
      resolveClientIp(
        request("198.51.100.4", { "cf-connecting-ip": "192.0.2.1" }),
        false,
      ),
    ).toBe("198.51.100.4");
  });

  it("uses CF-Connecting-IP behind Cloudflare, else the peer", () => {
    const viaTunnel = request("172.18.0.5", {
      "cf-connecting-ip": "198.51.100.4",
    });
    expect(resolveClientIp(viaTunnel, true)).toBe("198.51.100.4");
    expect(withTrustedClientIp(viaTunnel, true).get(CLIENT_IP_HEADER)).toBe(
      "198.51.100.4",
    );
    // Reached directly (no Cloudflare header): the peer, if it is public.
    expect(resolveClientIp(request("198.51.100.9"), true)).toBe("198.51.100.9");
    expect(resolveClientIp(request("172.18.0.5"), true)).toBeNull();
  });

  it("ignores a malformed CF-Connecting-IP", () => {
    expect(
      resolveClientIp(
        request(null, { "cf-connecting-ip": "1.2.3.4, 5.6.7.8" }),
        true,
      ),
    ).toBeNull();
    expect(
      resolveClientIp(new Headers({ "cf-connecting-ip": "::1" }), true),
    ).toBe("::1");
  });

  it("has no per-client key behind a proxy, tunnel or port forward", () => {
    // The peer is then the proxy, shared by every client: no bucket at all
    // rather than one bucket for everyone.
    for (const shared of [
      "127.0.0.1",
      "::1",
      "10.0.0.4",
      "172.17.0.1",
      "172.31.255.254",
      "192.168.0.110",
      "100.67.36.26",
      "169.254.1.1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "0.0.0.0",
    ]) {
      expect(isPerClientAddress(shared), shared).toBe(false);
      expect(resolveClientIp(request(shared), false), shared).toBeNull();
    }
    for (const routable of [
      "198.51.100.4",
      "8.8.8.8",
      "172.32.0.1",
      "100.128.0.1",
      "2001:db8::1",
      "2606:4700::1",
    ]) {
      expect(isPerClientAddress(routable), routable).toBe(true);
    }
  });

  it("says so when Cloudflare headers arrive while the flag is off", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const behindCloudflare = request("172.18.0.5", {
      "cf-connecting-ip": "198.51.100.4",
      "cf-ray": "8f00000000000000-AMS",
    });
    withTrustedClientIp(behindCloudflare, false);
    withTrustedClientIp(behindCloudflare, false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain("TRUST_CLOUDFLARE_PROXY");
    withTrustedClientIp(behindCloudflare, true);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
