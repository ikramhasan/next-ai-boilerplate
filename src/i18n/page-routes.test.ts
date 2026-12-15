import { describe, expect, it } from "vitest";
import { isPagePath } from "./page-routes";

describe("isPagePath", () => {
  it("matches the pages users address", () => {
    for (const path of [
      "/",
      "/admin",
      "/admin/users/3f0c1d2e-1111-4222-8333-944445555666",
      "/chat/abc",
      "/settings/security",
      "/sign-in/two-factor",
      "/storyboard/view/button",
    ]) {
      expect(isPagePath(path), path).toBe(true);
    }
  });

  it("refuses everything else, prefixed paths included", () => {
    for (const path of [
      "",
      "/x1234",
      "/en",
      "/bn/settings",
      "/en/chat/abc",
      "/chat",
      "/chat/abc/def",
      "/settings/x",
      "/_not-a-route",
      "/api/chat",
      "/admin/users/a/b",
      "/settings/",
    ]) {
      expect(isPagePath(path), path).toBe(false);
    }
  });
});
