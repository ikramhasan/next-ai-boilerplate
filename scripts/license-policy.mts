/*
 * Which licenses the app's production dependencies may carry
 * (`pnpm licenses:check`, scripts/check-licenses.mts).
 *
 * The project is MIT. Production dependencies ship inside the Docker image, so
 * they must be permissive, or weak copyleft used unmodified. A package outside
 * the policy needs an entry in PACKAGE_EXCEPTIONS that names the license it is
 * accepted under and why: when its license changes, the exception stops
 * matching and the check fails again until someone looks.
 *
 * Pure and dependency-free, so the unit tests import it directly.
 */

/** SPDX identifiers accepted anywhere in the production tree. */
const ALLOWED_LICENSES: ReadonlySet<string> = new Set([
  "0BSD",
  "Apache-2.0",
  "BlueOak-1.0.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC-BY-4.0", // Data only (caniuse-lite's browser tables).
  "CC0-1.0",
  "ISC",
  "MIT",
  "MIT-0",
  "MPL-2.0", // File-level copyleft; used unmodified (lightningcss).
  "Python-2.0", // Permissive (argparse).
  "Unlicense",
  "Zlib",
]);

interface PackageException {
  /** A package name, or a scope prefix ending in `*`. */
  name: string;
  /** The license `pnpm licenses` reports for it, exactly. */
  license: string;
  reason: string;
}

const PACKAGE_EXCEPTIONS: readonly PackageException[] = [
  {
    name: "@img/sharp-libvips-*",
    license: "LGPL-3.0-or-later",
    reason:
      "libvips, the prebuilt shared library sharp loads at run time: dynamically linked and unmodified, which the LGPL allows.",
  },
  {
    name: "@tiny-fish/sdk",
    license: "Unknown",
    reason:
      "TinyFish's official client for its own API (web tools); the package declares no license.",
  },
  {
    name: "@vercel/cli-auth",
    license: "Unknown",
    reason:
      "Apache-2.0 by its LICENSE file; its package.json has no license field (a Workflow SDK dependency).",
  },
];

/** A package as `pnpm licenses list --json` reports it. */
export interface LicensedPackage {
  name: string;
  versions: string[];
  license: string;
}

export interface LicenseVerdict {
  pkg: LicensedPackage;
  ok: boolean;
  exception?: PackageException;
}

/**
 * Whether an SPDX expression is satisfied by the allowed set: `A OR B` needs
 * one side, `A AND B` both, `A WITH exception` only `A` (an exception only
 * grants more). A trailing `+` ("or later") is read as the base license.
 * Anything that does not parse is not allowed.
 */
export function isLicenseAllowed(
  expression: string,
  allowed: ReadonlySet<string> = ALLOWED_LICENSES,
): boolean {
  const tokens = expression.match(/\(|\)|[^\s()]+/g) ?? [];
  let position = 0;

  const peek = () => tokens[position];
  const next = () => tokens[position++];

  function parseOr(): boolean {
    let result = parseAnd();
    while (peek()?.toUpperCase() === "OR") {
      next();
      const right = parseAnd();
      result = result || right;
    }
    return result;
  }

  function parseAnd(): boolean {
    let result = parseAtom();
    while (peek()?.toUpperCase() === "AND") {
      next();
      const right = parseAtom();
      result = result && right;
    }
    return result;
  }

  function parseAtom(): boolean {
    const token = next();
    if (token === undefined) {
      throw new Error("Unexpected end of license expression");
    }
    if (token === "(") {
      const inner = parseOr();
      if (next() !== ")") {
        throw new Error("Unbalanced parentheses in license expression");
      }
      return inner;
    }
    if (token === ")" || ["AND", "OR", "WITH"].includes(token.toUpperCase())) {
      throw new Error(`Unexpected "${token}" in license expression`);
    }
    if (peek()?.toUpperCase() === "WITH") {
      next();
      if (next() === undefined) {
        throw new Error("WITH without an exception");
      }
    }
    return allowed.has(token.replace(/\+$/, ""));
  }

  try {
    const result = parseOr();
    return position === tokens.length && result;
  } catch {
    return false;
  }
}

function exceptionMatches(exception: PackageException, pkg: LicensedPackage) {
  const nameMatches = exception.name.endsWith("*")
    ? pkg.name.startsWith(exception.name.slice(0, -1))
    : pkg.name === exception.name;
  return nameMatches && exception.license === pkg.license;
}

/** Every package with its verdict, and the exceptions nothing used. */
export function judgeLicenses(
  packages: readonly LicensedPackage[],
  exceptions: readonly PackageException[] = PACKAGE_EXCEPTIONS,
): { verdicts: LicenseVerdict[]; unusedExceptions: PackageException[] } {
  const used = new Set<PackageException>();
  const verdicts = packages.map((pkg): LicenseVerdict => {
    if (isLicenseAllowed(pkg.license)) {
      return { pkg, ok: true };
    }
    const exception = exceptions.find((entry) => exceptionMatches(entry, pkg));
    if (exception) {
      used.add(exception);
      return { pkg, ok: true, exception };
    }
    return { pkg, ok: false };
  });
  return {
    verdicts,
    unusedExceptions: exceptions.filter((entry) => !used.has(entry)),
  };
}
