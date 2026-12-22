import { describe, expect, it } from "vitest";
import { signupClaimHashes } from "./signup-claim";

const SECRET = "s".repeat(32);

describe("signupClaimHashes", () => {
  it("is one key, the same for every spelling of a mailbox", () => {
    const keys = signupClaimHashes("name@example.com", SECRET);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(signupClaimHashes(" NAME+2@example.com", SECRET)).toEqual(keys);
  });

  it("keeps the key of claims made before Gmail's dots were ignored", () => {
    const plain = signupClaimHashes("ab@gmail.com", SECRET);
    const dotted = signupClaimHashes("a.b@gmail.com", SECRET);
    expect(plain).toHaveLength(1);
    expect(dotted).toHaveLength(2);
    expect(dotted).toContain(plain[0]);
    expect(dotted).toEqual([...dotted].sort());
  });

  it("differs across mailboxes and secrets, and never contains the address", () => {
    const [key] = signupClaimHashes("name@example.com", SECRET);
    expect(signupClaimHashes("other@example.com", SECRET)).not.toContain(key);
    expect(signupClaimHashes("name@example.com", "t".repeat(32))).not.toContain(
      key,
    );
    expect(key).not.toContain("name");
  });
});
