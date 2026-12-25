import { quantile } from "../lib/record.mts";
import type { AnswerSample } from "./client.mts";
import type { MachineSample } from "./monitor.mts";

/** One number of simultaneous answers, held for a while. */
export interface Level {
  /** People asking at the same time, one answer each. */
  people: number;
  answers: AnswerSample[];
  machine: MachineSample[];
  pulls: number;
  pullFailures: number;
}

export interface LoadRun {
  label: string;
  date: string;
  commit: string;
  dirty: boolean;
  workerConcurrency: number | null;
  poolSize: number | null;
  machine: { cpus: number; model: string; memoryGb: number };
  levels: Level[];
}

/** What people would put up with; past any of these a level is "broken". */
export const LIMITS = {
  /** Slower to the first word of the answer than for one person alone. */
  extraFirstTextMs: 1000,
  /** A pause in the middle of the text long enough to look stuck. */
  pauseMs: 1000,
  /** Share of answers that may have one. */
  pausedShare: 0.05,
  /** Other work on the machine (cores) that makes a level's figures doubtful. */
  otherCpu: 1.5,
} as const;

export interface LevelSummary {
  people: number;
  answers: number;
  failed: number;
  reasons: string[];
  /** Tabs whose event stream or pull failed. */
  tabFailures: number;
  firstText: { p50: number; p95: number };
  gap: { p50: number; p99: number };
  longestPauseMs: number;
  pausedShare: number;
  totalP50Ms: number;
  serverCpu: number;
  postgresCpu: number;
  otherCpu: number;
  memoryMb: number;
  connections: number;
  jobsRunning: number;
  jobsWaiting: number;
  health: { p50: number; p95: number };
}

const sorted = (values: number[]) =>
  values.filter((value) => !Number.isNaN(value)).sort((a, b) => a - b);
const at = (values: number[], q: number) => quantile(sorted(values), q);
const most = (values: number[]) => Math.max(0, ...values);

/**
 * The samples from while everybody was streaming. People start spread over
 * one answer's length and ask twice, so the first third is still filling up
 * and the last one emptying.
 */
function whileFull(machine: MachineSample[]): MachineSample[] {
  const third = Math.floor(machine.length / 3);
  return machine.length < 3 ? machine : machine.slice(third, -third);
}

export function summarizeLevel(level: Level): LevelSummary {
  const { answers, machine } = level;
  const full = whileFull(machine);
  const longest = answers.map((answer) => most(answer.gapsMs));
  const gaps = answers.flatMap((answer) => answer.gapsMs);
  const firstText = answers.map((answer) => answer.firstTextMs);
  const health = full.map((sample) => sample.healthMs);
  const median = (key: keyof MachineSample) =>
    at(
      full.map((sample) => sample[key]),
      0.5,
    );
  const peak = (key: keyof MachineSample) =>
    most(machine.map((sample) => sample[key]));
  return {
    people: level.people,
    answers: answers.length,
    failed: answers.filter((answer) => !answer.ok).length,
    reasons: [
      ...new Set(answers.flatMap(({ reason }) => (reason ? [reason] : []))),
    ],
    tabFailures: level.pullFailures,
    firstText: { p50: at(firstText, 0.5), p95: at(firstText, 0.95) },
    gap: { p50: at(gaps, 0.5), p99: at(gaps, 0.99) },
    longestPauseMs: most(longest),
    pausedShare:
      longest.filter((pause) => pause > LIMITS.pauseMs).length /
      Math.max(1, answers.length),
    totalP50Ms: at(
      answers.map((answer) => answer.totalMs),
      0.5,
    ),
    serverCpu: median("serverCpu"),
    postgresCpu: median("postgresCpu"),
    otherCpu: median("otherCpu"),
    memoryMb: peak("serverMemoryMb"),
    connections: peak("connections"),
    jobsRunning: peak("jobsRunning"),
    jobsWaiting: peak("jobsWaiting"),
    health: { p50: at(health, 0.5), p95: at(health, 0.95) },
  };
}

/** Why a level is past what people put up with; empty: it holds. */
export function problemsOf(
  level: LevelSummary,
  alone: LevelSummary | undefined,
): string[] {
  const problems: string[] = [];
  if (level.failed > 0) {
    problems.push(`${level.failed} failed (${level.reasons.join(", ")})`);
  }
  if (level.tabFailures > 0) {
    problems.push(`${level.tabFailures} open tabs failed to sync`);
  }
  const extra = level.firstText.p95 - (alone?.firstText.p50 ?? 0);
  if (alone && extra > LIMITS.extraFirstTextMs) {
    problems.push(`first text ${(extra / 1000).toFixed(1)} s late (p95)`);
  }
  if (level.pausedShare > LIMITS.pausedShare) {
    problems.push(
      `${Math.round(level.pausedShare * 100)}% of answers paused over 1 s`,
    );
  }
  return problems;
}

const seconds = (ms: number) => (ms / 1000).toFixed(1);
const whole = (value: number) => String(Math.round(value));

const COLUMNS: [string, (level: LevelSummary) => string][] = [
  ["People", (l) => whole(l.people)],
  ["Answers (failed)", (l) => `${l.answers} (${l.failed})`],
  [
    "First text, s (p50 / p95)",
    (l) => `${seconds(l.firstText.p50)} / ${seconds(l.firstText.p95)}`,
  ],
  ["Gap, ms (p50 / p99)", (l) => `${whole(l.gap.p50)} / ${whole(l.gap.p99)}`],
  ["Longest pause, s", (l) => seconds(l.longestPauseMs)],
  ["Whole answer, s", (l) => seconds(l.totalP50Ms)],
  [
    "Health check, ms (p50 / p95)",
    (l) => `${whole(l.health.p50)} / ${whole(l.health.p95)}`,
  ],
  ["App CPU, cores", (l) => l.serverCpu.toFixed(2)],
  ["Postgres CPU, cores", (l) => l.postgresCpu.toFixed(2)],
  ["App memory, MB", (l) => whole(l.memoryMb)],
  ["Connections", (l) => whole(l.connections)],
  [
    "Jobs running / waiting",
    (l) => `${whole(l.jobsRunning)} / ${whole(l.jobsWaiting)}`,
  ],
  [
    "Other CPU, cores",
    (l) =>
      `${l.otherCpu.toFixed(1)}${l.otherCpu > LIMITS.otherCpu ? " (busy)" : ""}`,
  ],
];

const row = (cells: string[]) => `| ${cells.join(" | ")} |`;

export function renderRun(run: LoadRun): string {
  const levels = run.levels.map(summarizeLevel);
  const alone = levels.find((level) => level.people === 1);
  const header = [...COLUMNS.map(([name]) => name), "Verdict"];
  return [
    `# Load test: ${run.label}`,
    "",
    `${run.date}, commit ${run.commit}${run.dirty ? " with uncommitted changes" : ""}. ${run.machine.cpus} cores (${run.machine.model}), ${run.machine.memoryGb} GB, shared by the app, Postgres and this script.`,
    `Worker concurrency ${run.workerConcurrency ?? "unknown"}, workflow pool ${run.poolSize ?? "unknown"}.`,
    "",
    row(header),
    row(header.map(() => "---")),
    ...levels.map((level) =>
      row([
        ...COLUMNS.map(([, cell]) => cell(level)),
        problemsOf(level, alone).join("; ") || "holds",
      ]),
    ),
    "",
  ].join("\n");
}
