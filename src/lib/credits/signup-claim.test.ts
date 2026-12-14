import { describe, expect, it } from "vitest";
import { normaliseClaimEmail, signupClaimHash } from "./signup-claim";

const SECRET = "s".repeat(32);

describe("normaliseClaimEmail", () => {
  it("trims, lower-cases and drops the +tag of the local part", () => {
    expect(normaliseClaimEmail("  Name@Example.COM ")).toBe("name@example.com");
    expect(normaliseClaimEmail("name+1@example.com")).toBe("name@example.com");
    expect(normaliseClaimEmail("Name+a+b@Example.com")).toBe(
      "name@example.com",
    );
  });

  it("keeps a + in the domain and an address without a tag as is", () => {
    expect(normaliseClaimEmail("a.b@x.co")).toBe("a.b@x.co");
    expect(normaliseClaimEmail("a@b+c.com")).toBe("a@b+c.com");
  });
});

describe("signupClaimHash", () => {
  it("is the same for every spelling of one mailbox", () => {
    const hash = signupClaimHash("name@example.com", SECRET);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(signupClaimHash(" NAME+2@example.com", SECRET)).toBe(hash);
  });

  it("differs across mailboxes and secrets, and never contains the address", () => {
    const hash = signupClaimHash("name@example.com", SECRET);
    expect(signupClaimHash("other@example.com", SECRET)).not.toBe(hash);
    expect(signupClaimHash("name@example.com", "t".repeat(32))).not.toBe(hash);
    expect(hash).not.toContain("name");
  });
});
