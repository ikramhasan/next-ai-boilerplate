import { describe, expect, it } from "vitest";
import { mailboxOf } from "./mailbox";

describe("mailboxOf", () => {
  it.each([
    "sara.khan@gmail.com",
    "sarakhan@gmail.com",
    "s.a.r.a.k.h.a.n@gmail.com",
    " Sara.Khan+shop@Gmail.com ",
    "sarakhan@googlemail.com",
  ])("reads %s as one Gmail mailbox", (email) => {
    expect(mailboxOf(email)).toBe("sarakhan@gmail.com");
  });

  it("keeps dots everywhere else, a company's own domain included", () => {
    expect(mailboxOf("sara.khan@company.com")).toBe("sara.khan@company.com");
    expect(mailboxOf("sara.khan@mail.gmail.com.evil.com")).toBe(
      "sara.khan@mail.gmail.com.evil.com",
    );
  });

  it("drops a +tag at any provider, but not a name that starts with +", () => {
    expect(mailboxOf("sara+a+b@outlook.com")).toBe("sara@outlook.com");
    expect(mailboxOf("+sara@example.com")).toBe("+sara@example.com");
  });
});
