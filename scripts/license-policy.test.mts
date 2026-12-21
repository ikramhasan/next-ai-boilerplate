import { describe, expect, it } from "vitest";
import {
  isLicenseAllowed,
  judgeLicenses,
  type LicensedPackage,
} from "./license-policy.mts";

const pkg = (name: string, license: string): LicensedPackage => ({
  name,
  versions: ["1.0.0"],
  license,
});

describe("isLicenseAllowed", () => {
  it.each([
    "MIT",
    "Apache-2.0",
    "(MIT OR CC0-1.0)",
    "(AFL-2.1 OR BSD-3-Clause)",
    "MIT AND ISC AND BSD-3-Clause",
    "Apache-2.0 AND MIT",
    "Apache-2.0 WITH LLVM-exception",
    "MIT OR GPL-3.0-only",
    "((MIT))",
  ])("allows %s", (expression) => {
    expect(isLicenseAllowed(expression)).toBe(true);
  });

  it.each([
    "GPL-3.0-only",
    "AGPL-3.0-or-later",
    "MIT AND GPL-2.0-only",
    "SSPL-1.0",
    "Unknown",
    "",
    "MIT OR",
    "(MIT",
    "MIT)",
    "MIT WITH",
    "MIT ISC",
  ])("refuses %s", (expression) => {
    expect(isLicenseAllowed(expression)).toBe(false);
  });

  it("reads a trailing + as its base license", () => {
    expect(isLicenseAllowed("Apache-2.0+")).toBe(true);
    expect(isLicenseAllowed("GPL-2.0+")).toBe(false);
  });
});

describe("judgeLicenses", () => {
  const exceptions = [
    { name: "@img/sharp-libvips-*", license: "LGPL-3.0-or-later", reason: "r" },
    { name: "no-license-pkg", license: "Unknown", reason: "r" },
  ];

  it("accepts allowed packages and matching exceptions", () => {
    const { verdicts, unusedExceptions } = judgeLicenses(
      [
        pkg("react", "MIT"),
        pkg("@img/sharp-libvips-linux-x64", "LGPL-3.0-or-later"),
        pkg("no-license-pkg", "Unknown"),
      ],
      exceptions,
    );
    expect(verdicts.every((verdict) => verdict.ok)).toBe(true);
    expect(unusedExceptions).toEqual([]);
  });

  it("refuses a package outside the policy", () => {
    const { verdicts } = judgeLicenses([pkg("copyleft", "GPL-3.0-only")], []);
    expect(verdicts).toEqual([
      { pkg: pkg("copyleft", "GPL-3.0-only"), ok: false },
    ]);
  });

  it("stops excepting a package whose license changed", () => {
    const { verdicts, unusedExceptions } = judgeLicenses(
      [pkg("no-license-pkg", "AGPL-3.0-only")],
      exceptions,
    );
    expect(verdicts[0]?.ok).toBe(false);
    expect(unusedExceptions).toHaveLength(2);
  });

  it("does not let a wildcard reach outside its prefix", () => {
    const { verdicts } = judgeLicenses(
      [pkg("@img/sharp-linux-x64", "LGPL-3.0-or-later")],
      exceptions,
    );
    expect(verdicts[0]?.ok).toBe(false);
  });
});
