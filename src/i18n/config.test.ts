import { describe, expect, it } from "vitest";
import { isLocale, negotiateLocale } from "./config";

describe("negotiateLocale", () => {
  it("falls back to English without a usable header", () => {
    expect(negotiateLocale(null)).toBe("en");
    expect(negotiateLocale("")).toBe("en");
    expect(negotiateLocale("fr-FR,de;q=0.9")).toBe("en");
    expect(negotiateLocale(";;;,,q=")).toBe("en");
  });

  it("matches on the language part", () => {
    expect(negotiateLocale("bn-IN")).toBe("bn");
    expect(negotiateLocale("BN-bd")).toBe("bn");
    expect(negotiateLocale("en-GB,en;q=0.9")).toBe("en");
  });

  it("follows the quality order, then the header order", () => {
    expect(negotiateLocale("en;q=0.5,bn;q=0.8")).toBe("bn");
    expect(negotiateLocale("fr,bn;q=0.9,en;q=0.8")).toBe("bn");
    expect(negotiateLocale("bn,en")).toBe("bn");
    expect(negotiateLocale("en,bn")).toBe("en");
  });

  it("ignores languages refused with q=0", () => {
    expect(negotiateLocale("bn;q=0,en;q=0.1")).toBe("en");
  });
});

describe("isLocale", () => {
  it("accepts only our locales", () => {
    expect(isLocale("bn")).toBe(true);
    expect(isLocale("en")).toBe(true);
    expect(isLocale("bn-BD")).toBe(false);
    expect(isLocale("api")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});
