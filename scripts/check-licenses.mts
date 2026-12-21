/*
 * pnpm licenses:check
 *
 * Fails when a production dependency carries a license outside the policy in
 * scripts/license-policy.mts, or when an exception there no longer matches
 * anything (so the list never outlives its reasons). CI runs it on every
 * pull request.
 *
 * Runs on plain Node (type stripping), so it imports nothing from `src/`.
 */
import { execFileSync } from "node:child_process";
import { judgeLicenses, type LicensedPackage } from "./license-policy.mts";

const output = execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
const byLicense = JSON.parse(output) as Record<string, LicensedPackage[]>;
const packages = Object.values(byLicense).flat();

const { verdicts, unusedExceptions } = judgeLicenses(packages);
const refused = verdicts.filter((verdict) => !verdict.ok);
const excepted = verdicts.filter((verdict) => verdict.exception);

for (const { pkg, exception } of excepted) {
  console.info(
    `Accepted by exception: ${pkg.name}@${pkg.versions.join(", ")} (${pkg.license}): ${exception?.reason}`,
  );
}
for (const { pkg } of refused) {
  console.error(
    `Not allowed: ${pkg.name}@${pkg.versions.join(", ")} is "${pkg.license}". Replace it, or add a reasoned entry to PACKAGE_EXCEPTIONS in scripts/license-policy.mts.`,
  );
}
for (const exception of unusedExceptions) {
  console.error(
    `Unused exception: ${exception.name} (${exception.license}) matches no production dependency any more. Remove it from scripts/license-policy.mts.`,
  );
}

if (refused.length > 0 || unusedExceptions.length > 0) {
  process.exitCode = 1;
} else {
  console.info(
    `Licenses OK: ${packages.length} production packages, ${excepted.length} by exception.`,
  );
}
