import { describe, expect, it } from "vitest";
import { documentedVariables, isBuildInput } from "./e2e-build-inputs.mts";

describe("isBuildInput", () => {
  it.each([
    "src/app/[locale]/(app)/page.tsx",
    "src/content/blog/hello.mdx",
    "src/i18n/messages/bn/chat.json",
    "src/request-guard/preload.ts",
    "drizzle/0001_first.sql",
    "public/icon.svg",
    "next.config.ts",
    "package.json",
    "pnpm-lock.yaml",
    "patches/next.patch",
    ".env.local",
    "a-new-folder/file.ts",
  ])("builds again for %s", (path) => {
    expect(isBuildInput(path)).toBe(true);
  });

  it.each([
    "e2e/chat.spec.ts",
    "integration/auth.test.ts",
    "src/lib/log.test.ts",
    "docs/architecture.md",
    "AGENTS.md",
    "playwright.config.ts",
    "vitest.integration.config.mts",
  ])("keeps the build for %s", (path) => {
    expect(isBuildInput(path)).toBe(false);
  });
});

describe("documentedVariables", () => {
  it("reads set and commented out variables, once each", () => {
    expect(
      documentedVariables("B_KEY=x\n# A_KEY=\n#C_KEY=1\n# prose = no\nB_KEY=y"),
    ).toEqual(["A_KEY", "B_KEY", "C_KEY"]);
  });
});
