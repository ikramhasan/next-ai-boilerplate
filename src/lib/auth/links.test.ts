import { describe, expect, it, vi } from "vitest";
import { callbackFromVerificationUrl, verifyEmailUrl } from "@/lib/auth/links";
import { returnPathFrom } from "@/lib/auth/return-path";

vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { BETTER_AUTH_URL: "https://app.example/some/path" },
}));

const PLAIN =
  "https://app.example/api/auth/verify-email?token=tok&callbackURL=%2Fverify-email%3Fstatus%3Dok";

describe("verifyEmailUrl", () => {
  it("builds the plain link without a return path", () => {
    expect(verifyEmailUrl("tok")).toBe(PLAIN);
    expect(verifyEmailUrl("tok", null)).toBe(PLAIN);
  });

  it("carries the return path inside the callback", () => {
    const url = new URL(verifyEmailUrl("tok", "/share/abc"));
    expect(url.origin).toBe("https://app.example");
    expect(url.pathname).toBe("/api/auth/verify-email");
    expect(url.searchParams.get("token")).toBe("tok");
    expect(url.searchParams.get("callbackURL")).toBe(
      "/verify-email?status=ok&next=%2Fshare%2Fabc",
    );
  });

  it("survives Better Auth's redirect and its appended error", () => {
    const next = "/chat/1?q=a%20b&x=1#end";
    const callback = new URL(verifyEmailUrl("tok", next)).searchParams.get(
      "callbackURL",
    );
    // What Better Auth's `redirectOnError` would redirect to.
    const landed = new URL(
      `${callback}&error=TOKEN_EXPIRED`,
      "https://app.example",
    );
    expect(landed.pathname).toBe("/verify-email");
    expect(landed.searchParams.get("status")).toBe("ok");
    expect(landed.searchParams.get("error")).toBe("TOKEN_EXPIRED");
    expect(returnPathFrom(landed.searchParams.get("next"))).toBe(next);
  });

  it.each([
    "//evil.example",
    "https://evil.example",
    "/\\evil",
    "/api/x",
    "/",
    "/verify-email?status=ok",
    `/${"a".repeat(600)}`,
    "",
  ])("drops the hostile or useless return path %j", (next) => {
    expect(verifyEmailUrl("tok", next)).toBe(PLAIN);
  });
});

describe("callbackFromVerificationUrl", () => {
  it("reads the callbackURL Better Auth put in its link", () => {
    expect(
      callbackFromVerificationUrl(
        `http://attacker.example/api/auth/verify-email?token=x&callbackURL=${encodeURIComponent("/share/abc")}`,
      ),
    ).toBe("/share/abc");
  });

  it("returns null for no callback or an unparsable url", () => {
    expect(
      callbackFromVerificationUrl("https://app.example/api/auth/verify-email"),
    ).toBeNull();
    expect(callbackFromVerificationUrl("not a url")).toBeNull();
  });
});
