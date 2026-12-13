// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  CLIENT_IP_HEADER,
  resolveClientIp,
  withTrustedClientIp,
} from "@/lib/auth/client-ip";

const spoofed = new Headers({
  "x-forwarded-for": "203.0.113.9",
  "x-real-ip": "203.0.113.10",
  [CLIENT_IP_HEADER]: "203.0.113.11",
  "cf-connecting-ip": "198.51.100.4",
});

describe("client IP", () => {
  it("trusts nothing a client can send unless Cloudflare is in front", () => {
    expect(resolveClientIp(spoofed, false)).toBeNull();
    expect(
      withTrustedClientIp(spoofed, false).get(CLIENT_IP_HEADER),
    ).toBeNull();
  });

  it("uses CF-Connecting-IP behind Cloudflare, never the client's own header", () => {
    expect(resolveClientIp(spoofed, true)).toBe("198.51.100.4");
    expect(withTrustedClientIp(spoofed, true).get(CLIENT_IP_HEADER)).toBe(
      "198.51.100.4",
    );
  });

  it("ignores a malformed CF-Connecting-IP", () => {
    const bad = new Headers({ "cf-connecting-ip": "1.2.3.4, 5.6.7.8" });
    expect(resolveClientIp(bad, true)).toBeNull();
    expect(
      resolveClientIp(new Headers({ "cf-connecting-ip": "::1" }), true),
    ).toBe("::1");
  });
});
