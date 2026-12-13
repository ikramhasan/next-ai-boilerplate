import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/lib/auth/redirect";

describe("safeRedirectPath", () => {
  it.each([
    ["/", "/"],
    ["/settings", "/settings"],
    ["/settings/security?tab=2#passkeys", "/settings/security?tab=2#passkeys"],
    ["/chat/123?q=a%20b", "/chat/123?q=a%20b"],
  ])("keeps the same-origin path %s", (input, expected) => {
    expect(safeRedirectPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example",
    "http://evil.example/settings",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/%2F%2Fevil.example",
    "/%5Cevil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "settings",
    " /settings",
    "/settings\n",
    "/sett\tings",
    "/\u0000",
    "/api/auth/sign-out",
    "/api",
    "",
    `/${"a".repeat(3000)}`,
  ])("rejects %j", (input) => {
    expect(safeRedirectPath(input, "/fallback")).toBe("/fallback");
  });

  it("rejects non-strings", () => {
    expect(safeRedirectPath(null)).toBe("/");
    expect(safeRedirectPath(undefined)).toBe("/");
    expect(safeRedirectPath(["/settings"])).toBe("/");
    expect(safeRedirectPath({ toString: () => "/x" })).toBe("/");
  });

  it("normalises dot segments without leaving the origin", () => {
    expect(safeRedirectPath("/a/../../settings")).toBe("/settings");
  });
});
