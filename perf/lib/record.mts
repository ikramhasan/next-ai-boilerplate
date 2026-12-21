import { mkdirSync, writeFileSync } from "node:fs";

/*
 * What a scenario measured: one metric per row, with every raw sample.
 * Each spec file writes its rows to perf/.tmp/results/<scenario>.json;
 * `pnpm perf` merges them into perf/results/<label>.json and the table.
 */

export const RESULTS_DIR = "perf/.tmp/results";

export interface Metric {
  scenario: string;
  /** What was measured, e.g. "t200 complete". */
  name: string;
  /** CPU throttling rate (1 = none). */
  cpu: number;
  unit: "ms" | "count" | "bytes" | "MB" | "px" | "ratio";
  samples: number[];
  /** Shown in the table: a caveat, or why a number is not the app's. */
  note?: string;
  /** Extra raw data per sample (frame intervals, per-keystroke entries). */
  raw?: unknown[];
}

export interface Summary {
  n: number;
  median: number;
  p90: number;
  min: number;
  max: number;
}

/** Nearest-rank quantile of sorted values. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) {
    return Number.NaN;
  }
  const rank = Math.ceil(q * sorted.length) - 1;
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank))] as number;
}

export function summarize(samples: readonly number[]): Summary {
  const sorted = [...samples].sort((a, b) => a - b);
  return {
    n: sorted.length,
    median: quantile(sorted, 0.5),
    p90: quantile(sorted, 0.9),
    min: sorted[0] ?? Number.NaN,
    max: sorted.at(-1) ?? Number.NaN,
  };
}

export class Recorder {
  readonly scenario: string;
  readonly metrics: Metric[] = [];

  constructor(scenario: string) {
    this.scenario = scenario;
  }

  add(
    name: string,
    cpu: number,
    unit: Metric["unit"],
    samples: number[],
    extra: { note?: string; raw?: unknown } = {},
  ) {
    const existing = this.metrics.find(
      (metric) => metric.name === name && metric.cpu === cpu,
    );
    if (existing) {
      existing.samples.push(...samples);
      if (extra.raw !== undefined) {
        existing.raw = [...((existing.raw as unknown[]) ?? []), extra.raw];
      }
      return;
    }
    this.metrics.push({
      scenario: this.scenario,
      name,
      cpu,
      unit,
      samples: [...samples],
      note: extra.note,
      raw: extra.raw === undefined ? undefined : [extra.raw],
    });
  }

  /** Several metrics from one sample each, e.g. a switch's breakdown. */
  addAll(
    prefix: string,
    cpu: number,
    values: Record<string, { unit: Metric["unit"]; value: number }>,
  ) {
    for (const [key, { unit, value }] of Object.entries(values)) {
      this.add(`${prefix} ${key}`, cpu, unit, [value]);
    }
  }

  save() {
    mkdirSync(RESULTS_DIR, { recursive: true });
    writeFileSync(
      `${RESULTS_DIR}/${this.scenario}.json`,
      JSON.stringify(this.metrics),
    );
  }
}

/**
 * Repetitions: fewer with `--quick` (PERF_QUICK=1), more with `--reps <n>`
 * (PERF_REPS_SCALE).
 */
export function reps(full: number, quick = Math.max(2, Math.ceil(full / 3))) {
  if (process.env.PERF_QUICK === "1") {
    return quick;
  }
  return Math.ceil(full * Number(process.env.PERF_REPS_SCALE ?? 1));
}

/** CPU throttling rates to run at (PERF_CPU, default "1,4"). */
export function cpuRates(): number[] {
  return (process.env.PERF_CPU ?? "1,4").split(",").map(Number);
}
