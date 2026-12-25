/*
 * Versions written in more than one place must agree. Dependabot updates the
 * first place of each (docker-compose.yml, package.json); this test fails the
 * pull request until the copies follow.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { POSTGRES_MAJOR } from "./backup/postgres.mts";

const read = (path: string) => readFileSync(path, "utf8");

function only(matches: Iterable<RegExpMatchArray>, what: string): string[] {
  const values = [...matches].map((match) => match[1] ?? "");
  if (values.length === 0) {
    throw new Error(`No ${what} found`);
  }
  return values;
}

describe("pinned versions", () => {
  it("every Postgres image is the one docker-compose.yml runs", () => {
    const [compose] = only(
      read("docker-compose.yml").matchAll(/image: (postgres:\S+)/g),
      "Postgres image in docker-compose.yml",
    );
    for (const path of [
      "deploy/docker-compose.production.yml",
      ".github/workflows/ci.yml",
      "scripts/smoke-test-image.sh",
      "scripts/test-backup-image.sh",
    ]) {
      const images = only(
        read(path).matchAll(/(postgres:\d[\w.-]*)/g),
        `Postgres image in ${path}`,
      );
      expect(new Set(images), path).toEqual(new Set([compose]));
    }
  });

  it("the backup job's PostgreSQL programs match the server's major version", () => {
    const [major] = only(
      read("docker-compose.yml").matchAll(/image: postgres:(\d+)/g),
      "Postgres image in docker-compose.yml",
    );
    const packages = only(
      read("Dockerfile").matchAll(/\bpostgresql(\d+)/g),
      "PostgreSQL packages in the Dockerfile",
    );
    expect(new Set(packages)).toEqual(new Set([major]));
    expect(String(POSTGRES_MAJOR)).toBe(major);
  });

  it("the app's container gets none of the backup job's variables", () => {
    const compose = read("deploy/docker-compose.production.yml");
    const service = (name: string) =>
      compose
        .split(new RegExp(`^ {2}${name}:$`, "m"))[1]
        ?.split(/^ {2}\w/m)[0] ?? "";
    const names = only(
      service("backup").matchAll(/^ {6}((?:BACKUP|RESTORE)_\w+): /gm),
      "backup variables",
    );
    expect(names.length).toBeGreaterThan(10);
    const blanked = only(
      service("app").matchAll(/^ {6}(\w+): ""$/gm),
      "blanked variables",
    );
    expect(blanked.sort()).toEqual(names.sort());
  });

  it("every object store image is the one docker-compose.yml runs", () => {
    const [store] = only(
      read("docker-compose.yml").matchAll(/image: (rustfs\/\S+)/g),
      "RustFS image in docker-compose.yml",
    );
    for (const path of [
      "deploy/docker-compose.production.yml",
      "scripts/test-backup-image.sh",
    ]) {
      const images = only(
        read(path).matchAll(/(rustfs\/rustfs:\S+)/g),
        `RustFS image in ${path}`,
      );
      expect(new Set(images), path).toEqual(new Set([store]));
    }
  });

  it("the Dockerfile installs the pnpm in package.json's packageManager", () => {
    const { packageManager } = JSON.parse(read("package.json")) as {
      packageManager: string;
    };
    const installed = only(
      read("Dockerfile").matchAll(/npm install [^\n]*\b(pnpm@\S+)/g),
      "pnpm install in the Dockerfile",
    );
    expect(installed).toEqual([packageManager]);
  });

  it("every stage of the Dockerfile starts from the same Node image", () => {
    const bases = only(
      read("Dockerfile").matchAll(/^FROM (node:\S+)/gm),
      "Node base image",
    );
    expect(new Set(bases).size).toBe(1);
    expect(bases[0]).toMatch(/@sha256:[0-9a-f]{64}$/);
  });
});
