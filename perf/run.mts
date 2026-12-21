import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { cpus, loadavg, totalmem } from "node:os";
import { reanalyze } from "./lib/profile.mts";
import type { Metric } from "./lib/record.mts";
import { RESULTS_DIR } from "./lib/record.mts";
import {
  loadRun,
  RESULTS,
  type RunFile,
  renderMarkdown,
} from "./lib/report.mts";

/*
 * `pnpm perf [-- options]`: runs the scenarios against a production build
 * (perf/playwright.config.ts starts it on PERF_PORT, default 3941) and
 * writes perf/results/<label>.json and .md.
 *
 *   --label <name>   the run's name (default: run-<date>)
 *   --only a,b       scenarios: switch, first-open, switch-after-reload, hard-load,
 *                    streaming, scrolling, typing, sidebar, new-chat,
 *                    memory, bundle, profile (profile is never in the default set)
 *   --quick          fewer repetitions, for iterating
 *   --no-build       start the existing build instead of building first
 *   --cpu 1,4        CPU throttling rates (default 1,4)
 *   --reps 2         multiply every repetition count (for a noisy metric)
 *   --render <label> only write perf/results/<label>.md again from its .json
 *   --analyze <label> only redo perf/results/profiles/<label>/summary.md
 */

const SCENARIOS = [
  "switch",
  "first-open",
  "switch-after-reload",
  "hard-load",
  "streaming",
  "scrolling",
  "typing",
  "sidebar",
  "new-chat",
  "memory",
  "bundle",
];

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}
const flag = (name: string) => process.argv.slice(2).includes(`--${name}`);

const render = option("render");
if (render) {
  writeFileSync(`${RESULTS}/${render}.md`, renderMarkdown(loadRun(render)));
  console.info(`perf: wrote ${RESULTS}/${render}.md`);
  process.exit(0);
}

const analyze = option("analyze");
if (analyze) {
  reanalyze(`${RESULTS}/profiles/${analyze}`, analyze);
  console.info(`perf: wrote ${RESULTS}/profiles/${analyze}/summary.md`);
  process.exit(0);
}

const label =
  option("label") ??
  `run-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
if (!/^[\w.-]+$/.test(label)) {
  throw new Error(`--label: letters, digits, "." "-" "_" only (${label})`);
}
const only = option("only")?.split(",") ?? SCENARIOS;
for (const name of only) {
  if (![...SCENARIOS, "profile"].includes(name)) {
    throw new Error(`--only: unknown scenario ${name}`);
  }
}
const quick = flag("quick");

rmSync(RESULTS_DIR, { recursive: true, force: true });
mkdirSync(RESULTS, { recursive: true });
const files = only.map((name) => `perf/scenarios/${name}.spec.ts`);
const started = Date.now();
const load = loadavg();
const result = spawnSync(
  "pnpm",
  ["exec", "playwright", "test", "-c", "perf/playwright.config.ts", ...files],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      PERF_QUICK: quick ? "1" : "0",
      PERF_BUILD: flag("no-build") ? "0" : "1",
      PERF_CPU: option("cpu") ?? "1,4",
      PERF_REPS_SCALE: option("reps") ?? "1",
      PERF_LABEL: label,
    },
  },
);

const metrics: Metric[] = existsSync(RESULTS_DIR)
  ? readdirSync(RESULTS_DIR)
      .filter((file) => file.endsWith(".json"))
      .sort(
        (a, b) =>
          SCENARIOS.indexOf(a.replace(/\.json$/, "")) -
          SCENARIOS.indexOf(b.replace(/\.json$/, "")),
      )
      .flatMap(
        (file) =>
          JSON.parse(
            readFileSync(`${RESULTS_DIR}/${file}`, "utf8"),
          ) as Metric[],
      )
  : [];

if (metrics.length > 0) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const run: RunFile = {
    label,
    date: new Date(started).toISOString(),
    commit: git("rev-parse", "--short", "HEAD"),
    dirty: git("status", "--porcelain", "--", "src").length > 0,
    quick,
    machine: {
      cpus: cpus().length,
      model: cpus()[0]?.model ?? "unknown",
      load,
      memoryGb: Math.round(totalmem() / 1024 ** 3),
    },
    durationMs: Date.now() - started,
    metrics,
  };
  writeFileSync(`${RESULTS}/${label}.json`, `${JSON.stringify(run)}\n`);
  writeFileSync(`${RESULTS}/${label}.md`, renderMarkdown(run));
  console.info(`perf: wrote ${RESULTS}/${label}.json and .md`);
}
process.exit(result.status ?? 1);
