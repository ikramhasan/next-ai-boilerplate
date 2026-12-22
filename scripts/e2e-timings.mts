/*
 * pnpm e2e:timings <results.json>...
 *
 * Rewrites e2e/timings.json, which CI splits the end-to-end tests by
 * (e2e/shard-reporter.mts), from the JSON reports of one or more runs: the
 * `results.json` in CI's `playwright-report` artifact. Several runs are
 * averaged. Worth running when the shards' times drift apart.
 */
import { readFileSync, writeFileSync } from "node:fs";
import type { JSONReport, JSONReportSuite } from "@playwright/test/reporter";

const files = process.argv.slice(2);
if (files.length === 0) {
  process.stderr.write("Usage: pnpm e2e:timings <results.json>...\n");
  process.exit(1);
}

const seconds = new Map<string, number[]>();

function collect(suite: JSONReportSuite, path: string[]) {
  for (const spec of suite.specs) {
    const key = [...path, spec.title].join(" › ");
    for (const { results } of spec.tests) {
      const passed = results.find((result) => result.status === "passed");
      if (passed) {
        seconds.set(key, [...(seconds.get(key) ?? []), passed.duration / 1000]);
      }
    }
  }
  for (const child of suite.suites ?? []) {
    collect(child, [...path, child.title]);
  }
}

for (const file of files) {
  const report = JSON.parse(readFileSync(file, "utf8")) as JSONReport;
  for (const suite of report.suites) {
    collect(suite, [suite.title]);
  }
}

const timings = [...seconds]
  .sort(([a], [b]) => (a < b ? -1 : 1))
  .map(([key, runs]) => {
    const mean = runs.reduce((sum, run) => sum + run, 0) / runs.length;
    return [key, Math.round(mean * 10) / 10];
  });
writeFileSync(
  "e2e/timings.json",
  `${JSON.stringify(Object.fromEntries(timings), null, 2)}\n`,
);
process.stdout.write(`e2e/timings.json: ${timings.length} tests.\n`);
