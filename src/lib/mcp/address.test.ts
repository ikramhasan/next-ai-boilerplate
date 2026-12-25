import { describe, expect, it } from "vitest";
import { isPublicAddress } from "./address";

describe("isPublicAddress", () => {
  it("refuses private, loopback, link-local and metadata addresses", () => {
    for (const address of [
      "0.0.0.0",
      "10.1.2.3",
      "100.100.100.200",
      "127.0.0.1",
      "127.255.255.254",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "fe80::1",
      "fe80::1%eth0",
      "fc00::1",
      "fd00:ec2::254",
      "ff02::1",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("refuses IPv6 forms that carry an IPv4 address inside", () => {
    for (const address of [
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:8.8.8.8",
      "::127.0.0.1",
      "64:ff9b::a9fe:a9fe",
      "2002:7f00:1::",
      "2001:0:7f00:1::",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it("allows public addresses, and nothing that is no address", () => {
    for (const address of [
      "1.1.1.1",
      "172.15.0.1",
      "172.32.0.1",
      "2606:4700:4700::1111",
    ]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    for (const text of ["", "localhost", "0x7f.1", "2130706433", "1.1.1"]) {
      expect(isPublicAddress(text), text).toBe(false);
    }
  });
});
