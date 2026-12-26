/*
 * node scripts/e2e-build.mts
 *
 * The build step of a local `pnpm test:e2e` (playwright.config.ts): runs
 * `pnpm build`, unless `.next` already holds the build of exactly these
 * sources, settings and dependencies. Running a spec again, or after editing
 * only the spec, then starts at once.
 *
 * The record lives in `.next`, which `next build` empties, and names the
 * build it belongs to: any other build in between makes it worthless.
 * E2E_REBUILD=1 builds whatever the record says. CI never runs this.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { documentedVariables, isBuildInput } from "./e2e-build-inputs.mts";

const RECORD = ".next/e2e-build.json";
const BUILD_ID = ".next/BUILD_ID";
const SERVER = ".next/standalone/server.js";
/** Files Next.js reads that git ignores. */
const ENV_FILES = [
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
];
/** What pnpm installed, which can differ from the lockfile. */
const INSTALLED = "node_modules/.pnpm/lock.yaml";

/** Only ever stored as a hash: the settings include secrets. */
function fingerprint(): string {
  const hash = createHash("sha256");
  const add = (name: string, content: string | Buffer) => {
    hash.update(`${name}\0${content.length}\0`).update(content);
  };
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  )
    .split("\0")
    .filter((path) => path && isBuildInput(path));
  for (const path of [...new Set(files), ...ENV_FILES, INSTALLED].sort()) {
    // A tracked file that was deleted is still listed.
    if (existsSync(path)) {
      add(path, readFileSync(path));
    }
  }
  const documented = documentedVariables(readFileSync(".env.example", "utf8"));
  const settings = Object.keys(process.env).filter(
    (name) => /^(NEXT|NODE)_/.test(name) || documented.includes(name),
  );
  for (const name of settings.sort()) {
    add(name, process.env[name] ?? "");
  }
  add("node", process.version);
  return hash.digest("hex");
}

function recorded(): { fingerprint?: string; buildId?: string } {
  try {
    return JSON.parse(readFileSync(RECORD, "utf8"));
  } catch {
    return {};
  }
}

const buildId = () =>
  existsSync(BUILD_ID) ? readFileSync(BUILD_ID, "utf8") : undefined;

const wanted = fingerprint();
const last = recorded();
const upToDate =
  last.fingerprint === wanted &&
  last.buildId !== undefined &&
  last.buildId === buildId() &&
  existsSync(SERVER);

if (upToDate && !process.env.E2E_REBUILD) {
  console.log("Nothing the build reads has changed: using the last one.");
} else {
  const { status } = spawnSync("pnpm", ["build"], { stdio: "inherit" });
  if (status !== 0) {
    process.exit(status ?? 1);
  }
  // Sources edited while it built may or may not be in it: record nothing.
  if (fingerprint() === wanted) {
    writeFileSync(
      RECORD,
      JSON.stringify({ fingerprint: wanted, buildId: buildId() }),
    );
  }
}
