import { describe, expect, it } from "vitest";
import { signsInAtHome } from "./sign-in-page";

const at = (issuer: string, page: string, iss?: boolean) =>
  signsInAtHome({
    issuer,
    authorization_endpoint: page,
    ...(iss === undefined
      ? {}
      : { authorization_response_iss_parameter_supported: iss }),
  });

describe("signsInAtHome", () => {
  it("refuses a page of someone else", () => {
    for (const [issuer, page] of [
      ["https://evil.example", "https://honest.test/authorize"],
      ["https://evil.co.uk", "https://honest.co.uk/authorize"],
      ["https://evil.vercel.app", "https://honest.vercel.app/authorize"],
      ["http://127.0.0.1:1", "http://127.0.0.2:1/authorize"],
    ] as const) {
      expect(at(issuer, page), page).toBe(false);
      expect(at(issuer, page, false), page).toBe(false);
    }
    expect(signsInAtHome(undefined)).toBe(false);
  });

  it("allows its own site, and one that names itself in the answer", () => {
    expect(
      at("https://auth.mcp.acme.com", "https://mcp.acme.com/v1/authorize"),
    ).toBe(true);
    expect(at("http://127.0.0.1:1", "http://127.0.0.1:2/authorize")).toBe(true);
    expect(at("https://a.example", "https://b.test/authorize", true)).toBe(
      true,
    );
  });
});
