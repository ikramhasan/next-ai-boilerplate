import { writeFileSync } from "node:fs";
import { summarize } from "./lib/record.mts";
import {
  formatValue,
  isHeadline,
  keyOf,
  loadNoise,
  loadRun,
  RESULTS,
} from "./lib/report.mts";

/*
 * `pnpm perf:compare <a> <b> [--all] [--write-noise]`: the medians of two
 * runs side by side with the change in percent. A change smaller than the
 * metric's run-to-run noise (perf/results/noise.json, measured by running
 * the unchanged code twice; 5% where a metric has no figure) is marked
 * "~" and should not be believed.
 *
 * --all          every metric, not only the headlines
 * --write-noise  a and b are two runs of the same code: record each
 *                metric's difference as its noise (perf/results/noise.json)
 */

const args = process.argv.slice(2).filter((arg) => arg !== "--");
const labels = args.filter((arg) => !arg.startsWith("--"));
const [aLabel, bLabel] = labels;
if (!(aLabel && bLabel)) {
  console.error("usage: pnpm perf:compare <a> <b> [--all] [--write-noise]");
  process.exit(2);
}
const a = loadRun(aLabel);
const b = loadRun(bLabel);
const all = args.includes("--all");
const noise = loadNoise();
const DEFAULT_NOISE = 0.05;

function relativeChange(before: number, after: number): number {
  if (before === 0) {
    return after === 0 ? 0 : Number.POSITIVE_INFINITY;
  }
  return (after - before) / before;
}

function verdict(withinNoise: boolean, change: number): string {
  if (withinNoise) {
    return "~";
  }
  return change < 0 ? "better" : "worse";
}

const byKey = new Map(b.metrics.map((metric) => [keyOf(metric), metric]));
const rows: string[][] = [];
const measured: Record<string, number> = {};
for (const left of a.metrics) {
  const right = byKey.get(keyOf(left));
  if (!right) {
    continue;
  }
  const before = summarize(left.samples).median;
  const after = summarize(right.samples).median;
  const change = relativeChange(before, after);
  if (Number.isFinite(change) && left.unit !== "count") {
    measured[keyOf(left)] = Math.abs(change);
  }
  if (!(all || isHeadline(left))) {
    continue;
  }
  const threshold = noise[keyOf(left)] ?? DEFAULT_NOISE;
  const withinNoise = Math.abs(change) <= Math.max(threshold, DEFAULT_NOISE);
  rows.push([
    `${left.scenario}: ${left.name}`,
    `${left.cpu}x`,
    formatValue(before, left.unit),
    formatValue(after, left.unit),
    Number.isFinite(change)
      ? `${change > 0 ? "+" : ""}${(change * 100).toFixed(1)}%`
      : "new",
    verdict(withinNoise, change),
    `${(Math.max(threshold, DEFAULT_NOISE) * 100).toFixed(0)}%`,
  ]);
}

const header = ["Metric", "CPU", aLabel, bLabel, "Change", "", "Noise"];
const widths = header.map((title, column) =>
  Math.max(title.length, ...rows.map((row) => (row[column] ?? "").length)),
);
const line = (cells: string[]) =>
  cells.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ");
console.info(line(header));
console.info(widths.map((width) => "-".repeat(width)).join("  "));
for (const row of rows) {
  console.info(line(row));
}
console.info(
  '\nLower is better for every time, count and size. "~" = within the metric\'s run-to-run noise (or 5%): not a real change.',
);

if (args.includes("--write-noise")) {
  writeFileSync(
    `${RESULTS}/noise.json`,
    `${JSON.stringify(
      {
        from: [aLabel, bLabel],
        note: "Relative difference of each metric's median between two runs of the same code.",
        metrics: measured,
      },
      null,
      2,
    )}\n`,
  );
  console.info(`perf: wrote ${RESULTS}/noise.json`);
}
