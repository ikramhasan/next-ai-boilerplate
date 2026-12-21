import { existsSync, readFileSync } from "node:fs";
import { type Metric, summarize } from "./record.mts";

/*
 * The run's files: perf/results/<label>.json (every raw sample) and
 * perf/results/<label>.md (the tables), and the comparison of two runs.
 */

export interface RunFile {
  label: string;
  date: string;
  commit: string;
  dirty: boolean;
  quick: boolean;
  machine: { cpus: number; model: string; load: number[]; memoryGb: number };
  durationMs: number;
  metrics: Metric[];
}

export const RESULTS = "perf/results";

export function loadRun(label: string): RunFile {
  const path = label.endsWith(".json") ? label : `${RESULTS}/${label}.json`;
  return JSON.parse(readFileSync(path, "utf8")) as RunFile;
}

export function formatValue(value: number, unit: Metric["unit"]): string {
  if (!Number.isFinite(value)) {
    return "–";
  }
  switch (unit) {
    case "bytes":
      return value >= 1024 * 1024
        ? `${(value / 1024 / 1024).toFixed(2)} MB`
        : `${(value / 1024).toFixed(1)} kB`;
    case "MB":
      return `${value.toFixed(1)} MB`;
    case "ratio":
      return value.toFixed(3);
    case "px":
      return `${Math.round(value)} px`;
    case "count":
      return Number.isInteger(value) ? String(value) : value.toFixed(1);
    default:
      return value >= 100 ? `${Math.round(value)}` : value.toFixed(1);
  }
}

/** Headline rows: the metrics the next stage is judged on. */
const HEADLINES: [string, RegExp][] = [
  ["switch", /^t(4|30|200|1000) (complete|first paint)$/],
  ["switch", /^t(200|1000) script \(CDP\)$/],
  ["first-open", /^t(30|200|1000) (complete|script \(CDP\))$/],
  ["switch-after-reload", /^t(30|200) complete$/],
  [
    "hard-load",
    /^(warm|cold) t(30|200|1000) @0ms (conversation visible|interactive)$/,
  ],
  ["streaming", /^(t200|new chat) mock:long (frame p95|script \(CDP\))$/],
  ["scrolling", /^t(200|1000) (frame p95|script \(CDP\))$/],
  ["typing", /^(t200|t1000|t200 while streaming) key→frame p95$/],
  ["sidebar", /^(warm reload: list visible|open row menu|pin .*)$/],
  ["new-chat", /^from t(200|1000): composer ready$/],
  [
    "memory",
    /^1000-message thread open: JS heap$|after 10 more chats: JS heap$/,
  ],
  ["bundle", /^\/chat\/<id>: JS (decoded|transferred)$/],
];

export function isHeadline(metric: Metric): boolean {
  return HEADLINES.some(
    ([scenario, pattern]) =>
      metric.scenario === scenario && pattern.test(metric.name),
  );
}

/** The metric's run-to-run noise, as a cell ("noisy" over 5%). */
function noiseCell(metric: Metric, noise: Record<string, number>): string {
  const value = noise[keyOf(metric)];
  if (value === undefined) {
    return "–";
  }
  const percent = `${(value * 100).toFixed(1)}%`;
  return value > 0.05 ? `**${percent} noisy**` : percent;
}

function row(
  metric: Metric,
  noise: Record<string, number>,
  withScenario = false,
): string {
  const s = summarize(metric.samples);
  const f = (value: number) => formatValue(value, metric.unit);
  const name = withScenario
    ? `${metric.scenario}: ${metric.name}`
    : metric.name;
  return `| ${name} | ${metric.cpu}x | ${s.n} | ${f(s.median)} | ${f(s.p90)} | ${f(s.min)} | ${f(s.max)} | ${metric.unit} | ${noiseCell(metric, noise)} |`;
}

const HEADER =
  "| Metric | CPU | n | Median | p90 | Min | Max | Unit | Noise |\n| --- | --- | --: | --: | --: | --: | --: | --- | --: |";

export function renderMarkdown(run: RunFile): string {
  const noise = loadNoise();
  const lines = [
    `# Performance run: ${run.label}`,
    "",
    `${run.date} · commit ${run.commit}${run.dirty ? " (uncommitted changes)" : ""} · ${run.quick ? "quick" : "full"} run · ${Math.round(run.durationMs / 60000)} min`,
    "",
    `Machine: ${run.machine.model}, ${run.machine.cpus} threads, ${run.machine.memoryGb} GB, load ${run.machine.load.map((value) => value.toFixed(2)).join(" ")} at the start. Headless Chromium, 1280×800, production build on localhost (HTTP/1.1). CPU throttling is Chrome's simulation (\`Emulation.setCPUThrottlingRate\`). Times in ms unless stated. See perf/README.md for what each metric means. Noise: the median's difference between two runs of the same code (perf/results/noise.json); a change smaller than that (or 5%) is not real; "–" for counts (rare events: trust them only for large changes).`,
    "",
    "## Headlines",
    "",
    HEADER,
    ...run.metrics.filter(isHeadline).map((metric) => row(metric, noise, true)),
    "",
  ];
  const scenarios = [...new Set(run.metrics.map((metric) => metric.scenario))];
  for (const scenario of scenarios) {
    const metrics = run.metrics.filter(
      (metric) => metric.scenario === scenario,
    );
    lines.push(
      `## ${scenario}`,
      "",
      HEADER,
      ...metrics.map((metric) => row(metric, noise)),
      "",
    );
    const notes = metrics.filter((metric) => metric.note);
    for (const metric of notes) {
      lines.push(`- ${metric.name}: ${metric.note}`);
    }
    if (notes.length > 0) {
      lines.push("");
    }
  }
  return lines.join("\n");
}

/** Per-metric run-to-run noise (relative), if measured (perf/results/noise.json). */
export function loadNoise(): Record<string, number> {
  const path = `${RESULTS}/noise.json`;
  return existsSync(path)
    ? (
        JSON.parse(readFileSync(path, "utf8")) as {
          metrics: Record<string, number>;
        }
      ).metrics
    : {};
}

export const keyOf = (metric: Metric) =>
  `${metric.scenario} | ${metric.name} | ${metric.cpu}x`;
