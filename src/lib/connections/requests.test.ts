import { describe, expect, it } from "vitest";
import {
  connectNoticePath,
  isAllowedConnectUrl,
  MAX_STATUS_TOOLKITS,
  parseConnectNotice,
  parseLinkRequest,
  parseStatusToolkits,
  wantsJson,
} from "./requests";

describe("parseLinkRequest", () => {
  it("takes a toolkit and a safe way back", () => {
    expect(
      parseLinkRequest({ toolkit: "googledocs", return: "/connections?q=doc" }),
    ).toEqual({ toolkit: "googledocs", returnTo: "/connections?q=doc" });
    expect(parseLinkRequest({ toolkit: " GMAIL " })).toEqual({
      toolkit: "gmail",
    });
    expect(parseLinkRequest({ toolkit: "_1password" })).toEqual({
      toolkit: "_1password",
    });
  });

  it("drops an unsafe way back instead of following it", () => {
    for (const value of [
      "https://evil.example/",
      "//evil.example",
      "/\\evil.example",
      "/api/connections/link",
      "javascript:alert(1)",
      "/%2F%2Fevil.example",
      42,
    ]) {
      expect(parseLinkRequest({ toolkit: "gmail", return: value })).toEqual({
        toolkit: "gmail",
      });
    }
  });

  it("refuses a missing or malformed toolkit", () => {
    for (const input of [
      null,
      "gmail",
      {},
      { toolkit: "" },
      { toolkit: "../admin" },
      { toolkit: "gmail?x=1" },
      { toolkit: "a".repeat(65) },
      { toolkit: ["gmail"] },
    ]) {
      expect(parseLinkRequest(input)).toBeNull();
    }
  });
});

describe("isAllowedConnectUrl", () => {
  it("allows only the provider's hosted page over https", () => {
    const real = { mocked: false };
    expect(
      isAllowedConnectUrl("https://connect.composio.dev/link/lk_1", real),
    ).toBe(true);
    for (const url of [
      "http://connect.composio.dev/link/lk_1",
      "https://connect.composio.dev.evil.example/link",
      "https://evil.example/https://connect.composio.dev",
      "https://user:pass@connect.composio.dev/link",
      "https://connect.composio.dev:8443/link",
      "/connections/mock-authorize?token=x",
      "not a url",
    ]) {
      expect(isAllowedConnectUrl(url, real)).toBe(false);
    }
  });

  it("allows only our own stand-in page for the mock", () => {
    const mock = { mocked: true };
    expect(
      isAllowedConnectUrl("/connections/mock-authorize?token=abc", mock),
    ).toBe(true);
    for (const url of [
      "https://connect.composio.dev/link/lk_1",
      "//evil.example/connections/mock-authorize?token=abc",
      "/connections/callback?status=success",
    ]) {
      expect(isAllowedConnectUrl(url, mock)).toBe(false);
    }
  });
});

describe("parseStatusToolkits", () => {
  it("reads distinct, valid slugs", () => {
    expect(parseStatusToolkits("gmail, googledocs,gmail,,")).toEqual([
      "gmail",
      "googledocs",
    ]);
  });

  it("refuses missing, empty, oversized or malformed lists", () => {
    const tooMany = Array.from(
      { length: MAX_STATUS_TOOLKITS + 1 },
      (_, index) => `app${index}`,
    ).join(",");
    for (const value of [
      null,
      "",
      ",,",
      tooMany,
      "gmail,../x",
      "x".repeat(1001),
    ]) {
      expect(parseStatusToolkits(value)).toBeNull();
    }
  });
});

describe("connect notices", () => {
  it("round-trips the notice path", () => {
    const url = new URL(
      connectNoticePath("not-connectable", "googledocs"),
      "http://n.invalid",
    );
    expect(url.pathname).toBe("/connections");
    expect(
      parseConnectNotice(
        url.searchParams.get("notice"),
        url.searchParams.get("toolkit"),
      ),
    ).toEqual({ notice: "not-connectable", toolkit: "googledocs" });
  });

  it("ignores unknown notices and keeps a bad slug out", () => {
    expect(parseConnectNotice("<script>", "gmail")).toBeNull();
    expect(parseConnectNotice("unavailable", "<b>x</b>")).toEqual({
      notice: "unavailable",
      toolkit: null,
    });
  });
});

describe("wantsJson", () => {
  it("is true only when the request asks for JSON", () => {
    const request = (accept?: string) =>
      new Request("http://n.invalid", {
        headers: accept ? { accept } : {},
      });
    expect(wantsJson(request("application/json"))).toBe(true);
    expect(
      wantsJson(
        request(
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ),
      ),
    ).toBe(false);
    expect(wantsJson(request())).toBe(false);
  });
});
