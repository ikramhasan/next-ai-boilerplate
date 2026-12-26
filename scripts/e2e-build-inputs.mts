/*
 * Which files `next build` turns into the server the end-to-end tests run
 * against. Named by what stays out, so a new folder counts until someone
 * says it does not: a build too many costs a minute, a stale one costs a
 * wrong test result.
 */
const NOT_BUILT = [
  /^(\.agents|\.claude|\.github|\.vscode|deploy|docs|e2e|integration|perf|test-fixtures)\//,
  /\.test\.(ts|tsx|mts)$/,
  /^[^/]+\.md$/,
  /^(playwright|vitest|vitest\.integration)\.config\.m?ts$/,
  /^(vitest\.setup\.ts|biome\.jsonc?|knip\.jsonc?|lefthook\.yml|skills-lock\.json)$/,
];

/** Whether changing this file (path from the repository root) needs a build. */
export function isBuildInput(path: string): boolean {
  return !NOT_BUILT.some((pattern) => pattern.test(path));
}

/** The variable names `.env.example` documents, commented out ones included. */
export function documentedVariables(envExample: string): string[] {
  const names = [...envExample.matchAll(/^#? ?([A-Z][A-Z0-9_]*)=/gm)].map(
    (match) => match[1] ?? "",
  );
  return [...new Set(names)].sort();
}
