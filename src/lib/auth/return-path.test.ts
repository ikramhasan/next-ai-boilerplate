import { describe, expect, it } from "vitest";
import {
  isGiftReturn,
  isSharedChatReturn,
  MAX_RETURN_PATH_LENGTH,
  returnPathFrom,
  withReturnPath,
} from "@/lib/auth/return-path";

describe("returnPathFrom", () => {
  it.each([
    ["/settings/security", "/settings/security"],
    [
      "/share/0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11",
      "/share/0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11",
    ],
    ["/chat/1?q=a%20b&x=1#end", "/chat/1?q=a%20b&x=1#end"],
  ])("keeps %s", (input, expected) => {
    expect(returnPathFrom(input)).toBe(expected);
  });

  it.each([
    "/",
    "//evil.example",
    "https://evil.example",
    "/\\evil",
    "/%2F%2Fevil.example",
    "/api/x",
    "/verify-email",
    "/verify-email?status=ok&next=%2Fsettings",
    "javascript:alert(1)",
    "",
    `/${"a".repeat(MAX_RETURN_PATH_LENGTH)}`,
    null,
    undefined,
    ["/settings"],
  ])("drops %j", (input) => {
    expect(returnPathFrom(input)).toBeNull();
  });

  it("keeps a path of exactly the maximum length", () => {
    const path = `/${"a".repeat(MAX_RETURN_PATH_LENGTH - 1)}`;
    expect(returnPathFrom(path)).toBe(path);
  });
});

describe("withReturnPath", () => {
  it("leaves the path alone without a return path", () => {
    expect(withReturnPath("/sign-in", null)).toBe("/sign-in");
    expect(withReturnPath("/sign-in", undefined)).toBe("/sign-in");
  });

  it("adds an encoded next, after any query", () => {
    expect(withReturnPath("/sign-up", "/share/abc")).toBe(
      "/sign-up?next=%2Fshare%2Fabc",
    );
    expect(
      withReturnPath("/check-email?reason=unverified", "/chat/1?a=1&b=2"),
    ).toBe("/check-email?reason=unverified&next=%2Fchat%2F1%3Fa%3D1%26b%3D2");
  });

  it("round-trips through URLSearchParams", () => {
    const next = "/chat/1?q=a%20b&x=1#end";
    const url = new URL(withReturnPath("/sign-in", next), "http://n.invalid");
    expect(returnPathFrom(url.searchParams.get("next"))).toBe(next);
  });
});

describe("isSharedChatReturn", () => {
  it.each([
    ["/share/abc", true],
    ["/share/abc?x=1", true],
    ["/share", false],
    ["/shared/abc", false],
    ["/settings/share/abc", false],
    [null, false],
  ])("%j -> %s", (input, expected) => {
    expect(isSharedChatReturn(input)).toBe(expected);
  });
});

describe("isGiftReturn", () => {
  it.each([
    ["/redeem/K7M2-9QXR-ABCD-2345", true],
    ["/share/abc", false],
    [null, false],
  ])("%j → %s", (input, expected) => {
    expect(isGiftReturn(input)).toBe(expected);
  });
});
