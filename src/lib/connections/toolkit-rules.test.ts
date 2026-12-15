import { describe, expect, it } from "vitest";
import { authKindOf, isProviderToolkit, logoUrlOf } from "./toolkit-rules";

describe("authKindOf", () => {
  const cases: [
    string,
    { noAuth?: boolean; schemes?: string[]; managed?: string[] },
    ReturnType<typeof authKindOf>,
  ][] = [
    [
      "no-auth wins over everything",
      { noAuth: true, schemes: ["NO_AUTH"] },
      "none",
    ],
    [
      "no-auth even with managed schemes",
      { noAuth: true, managed: ["OAUTH2"] },
      "none",
    ],
    [
      "Composio-managed OAuth",
      { schemes: ["OAUTH2"], managed: ["OAUTH2"] },
      "managed",
    ],
    [
      "managed beside S2S",
      { schemes: ["OAUTH2", "S2S_OAUTH2"], managed: ["OAUTH2"] },
      "managed",
    ],
    ["API key", { schemes: ["API_KEY"] }, "credentials"],
    ["basic auth", { schemes: ["BASIC"] }, "credentials"],
    ["bearer token", { schemes: ["BEARER_TOKEN"] }, "credentials"],
    ["dynamic client registration", { schemes: ["DCR_OAUTH"] }, "credentials"],
    [
      "API key beside our-own OAuth",
      { schemes: ["API_KEY", "OAUTH2"] },
      "credentials",
    ],
    [
      "plain OAuth2 without a managed app",
      { schemes: ["OAUTH2"] },
      "unavailable",
    ],
    [
      "server-to-server OAuth alone",
      { schemes: ["S2S_OAUTH2"] },
      "unavailable",
    ],
    [
      "OAuth2 and S2S, unmanaged",
      { schemes: ["OAUTH2", "S2S_OAUTH2"] },
      "unavailable",
    ],
    ["no schemes at all", {}, "unavailable"],
    ["an unknown scheme", { schemes: ["SAML"] }, "unavailable"],
  ];

  it.each(cases)("%s", (_label, input, expected) => {
    expect(
      authKindOf({
        noAuth: input.noAuth ?? false,
        authSchemes: input.schemes ?? [],
        managedAuthSchemes: input.managed ?? [],
      }),
    ).toBe(expected);
  });
});

describe("logoUrlOf", () => {
  it.each([
    [
      "https://logos.composio.dev/api/gmail",
      "https://logos.composio.dev/api/gmail",
    ],
    [
      "https://logos.composio.dev/api/x?size=64",
      "https://logos.composio.dev/api/x?size=64",
    ],
  ])("keeps %s", (input, expected) => {
    expect(logoUrlOf(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "not a url",
    "http://logos.composio.dev/api/gmail",
    "https://flutterwave.com/favicon.ico",
    "https://logos.composio.dev.evil.example/api/x",
    "https://evil.example/logos.composio.dev/api/x",
    "https://sub.logos.composio.dev/api/x",
    "https://logos.composio.dev:8443/api/x",
    "https://user:pass@logos.composio.dev/api/x",
    "data:image/svg+xml,<svg/>",
    "javascript:alert(1)",
    "//logos.composio.dev/api/x",
  ])("drops %s", (input) => {
    expect(logoUrlOf(input)).toBeNull();
  });
});

describe("isProviderToolkit", () => {
  it.each(["composio", "composio_search", "COMPOSIO", "Composio_Tools"])(
    "hides %s",
    (slug) => {
      expect(isProviderToolkit(slug)).toBe(true);
    },
  );

  it.each([
    "gmail",
    "composiolike",
    "my_composio",
    "composio-search",
    "xcomposio",
    "",
  ])("keeps %s", (slug) => {
    expect(isProviderToolkit(slug)).toBe(false);
  });
});
