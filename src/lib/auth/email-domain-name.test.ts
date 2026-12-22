import { isDisposableEmailDomain } from "disposable-email-domains-js";
import { describe, expect, it } from "vitest";
import { domainAndParents, normalizeEmailDomain } from "./email-domain-name";

describe("normalizeEmailDomain", () => {
  it("takes a domain however it is typed", () => {
    expect(normalizeEmailDomain(" @Example.COM ")).toBe("example.com");
    expect(normalizeEmailDomain("mail.example.co.uk")).toBe(
      "mail.example.co.uk",
    );
  });

  it.each(["", "com", "a@b.com", "https://x.com", "x..com", "-x.com", "x com"])(
    "refuses %j",
    (value) => {
      expect(normalizeEmailDomain(value)).toBeNull();
    },
  );
});

describe("domainAndParents", () => {
  it("lists the domain, then its parents, without the bare ending", () => {
    expect(domainAndParents("A.b.example.com.")).toEqual([
      "a.b.example.com",
      "b.example.com",
      "example.com",
    ]);
    expect(domainAndParents("com")).toEqual([]);
  });
});

// The list is a dependency: an update that would lock real people out (or
// that lost its data) fails here.
describe("the bundled list", () => {
  it.each([
    "gmail.com",
    "googlemail.com",
    "outlook.com",
    "hotmail.com",
    "yahoo.com",
    "icloud.com",
    "proton.me",
    "protonmail.com",
    "fastmail.com",
    "zoho.com",
    "gmx.de",
    "qq.com",
    "naver.com",
    // Forwarding services real customers use.
    "privaterelay.appleid.com",
    "duck.com",
    "mozmail.com",
    "simplelogin.com",
    "passmail.net",
    "addy.io",
  ])("allows %s", (domain) => {
    expect(isDisposableEmailDomain(domain)).toBe(false);
  });

  it.each(["mailinator.com", "yopmail.com", "guerrillamail.com"])(
    "refuses %s and its subdomains",
    (domain) => {
      expect(isDisposableEmailDomain(domain)).toBe(true);
      expect(isDisposableEmailDomain(`x.${domain}`)).toBe(true);
    },
  );
});
