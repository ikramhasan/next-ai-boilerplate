import { describe, expect, it } from "vitest";
import {
  adminReturnPath,
  safeRedirectPath,
  withSearchParams,
} from "@/lib/auth/redirect";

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
    // `.` and `..` resolve away and would leave `//evil.example`.
    "/.//evil.example",
    "/..//evil.example",
    "/x/..//evil.example",
    "/%2e//evil.example",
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

describe("adminReturnPath", () => {
  it("keeps an admin page, its query included", () => {
    expect(adminReturnPath("/admin")).toBe("/admin");
    expect(adminReturnPath("/admin/users/1?tab=chats")).toBe(
      "/admin/users/1?tab=chats",
    );
  });

  it("sends anything else to the admin home", () => {
    for (const value of [
      undefined,
      "",
      "/",
      "/administrator",
      "/settings",
      "/admin/verify",
      "/admin/verify?next=/admin/users",
      "//evil.example/admin",
      "https://evil.example/admin",
      ["/admin/users"],
    ]) {
      expect(adminReturnPath(value), String(value)).toBe("/admin");
    }
  });
});

describe("withSearchParams", () => {
  it("keeps the path alone without a query", () => {
    expect(withSearchParams("/admin/users", {})).toBe("/admin/users");
    expect(withSearchParams("/admin/users", { q: undefined })).toBe(
      "/admin/users",
    );
  });

  it("adds every value, encoded, and survives the passkey check", () => {
    const path = withSearchParams("/admin/users/1/chats/2", {
      message: "abc",
      tag: ["a b", "c&d"],
    });
    expect(path).toBe("/admin/users/1/chats/2?message=abc&tag=a+b&tag=c%26d");
    expect(adminReturnPath(path)).toBe(path);
  });
});
