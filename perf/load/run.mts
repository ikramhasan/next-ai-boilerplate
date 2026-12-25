import {
  type ChildProcess,
  execFileSync,
  spawn,
  spawnSync,
} from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import type { Client } from "pg";
import { database, type Session } from "../../e2e/chat-helpers.mts";
import { scriptFor } from "../../src/lib/ai/mock/scenarios.ts";
import { type AnswerSample, askOnce, OpenTab } from "./client.mts";
import { Monitor, machineLoad } from "./monitor.mts";
import {
  type Level,
  LIMITS,
  type LoadRun,
  problemsOf,
  renderRun,
  summarizeLevel,
} from "./report.mts";
import { checkTarget, connectionsNeeded, isLoopback } from "./target.mts";
import { signedInUsers } from "./users.mts";

/*
 * `pnpm perf:load [-- options]`: how many answers one server can stream at
 * once. Starts the production build with the mock model, lets more and more
 * people ask at the same time, and writes what they and the server went
 * through to perf/results/<label>.json and .md. See perf/load/README.md.
 *
 *   --label <name>              the run's name (default: load-<date>)
 *   --levels 1,10,20            people asking at once, one level after another
 *                               (from 1: what the others are compared with)
 *   --answers 2                 answers each person asks for, in a row
 *   --worker-concurrency <n>    WORKFLOW_POSTGRES_WORKER_CONCURRENCY to test
 *   --pool <n>                  WORKFLOW_POSTGRES_MAX_POOL_SIZE to test
 *                               (default: worker concurrency + 2)
 *   --no-build                  start the existing build
 *   --all                       go on after two levels in a row broke
 *   --target <url>              a server that is running already
 *   --allow-host <host:port>    needed when that is another machine
 *   --render <label>            only write the .md again from its .json
 */

const RESULTS = "perf/results";
const PORT = Number(process.env.PERF_LOAD_PORT ?? 3943);
const PROMPT = "Tell me about durable streaming. mock:realistic";
/** About what one `mock:realistic` answer takes. */
const ANSWER_MS = 19_000;
/** Connections left alone for everything else on the same Postgres. */
const SPARE_CONNECTIONS = 10;

function option(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}
const flag = (name: string) => process.argv.slice(2).includes(`--${name}`);

function count(name: string, fallback: number): number {
  const value = Number(option(name) ?? fallback);
  if (!(Number.isSafeInteger(value) && value > 0)) {
    throw new Error(`--${name}: a whole number above 0`);
  }
  return value;
}

const say = (text: string) =>
  console.info(`${new Date().toISOString().slice(11, 19)} ${text}`);
/** A load test's events belong in nobody's project (empty means unset). */
const NO_ANALYTICS = {
  NEXT_PUBLIC_POSTHOG_KEY: "",
  NEXT_PUBLIC_POSTHOG_HOST: "",
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Refuse rather than take every connection of a shared Postgres. */
async function checkConnections(db: Client, poolSize: number) {
  const { rows } = await db.query<{ used: number; most: number }>(
    "select (select count(*)::int from pg_stat_activity) as used, current_setting('max_connections')::int as most",
  );
  const { used = 0, most = 0 } = rows[0] ?? {};
  const needed = connectionsNeeded(poolSize);
  if (used + needed + SPARE_CONNECTIONS > most) {
    throw new Error(
      `Postgres allows ${most} connections, ${used} are in use and this run may take ${needed}: lower --pool or stop something else.`,
    );
  }
}

async function startServer(
  baseURL: string,
  concurrency: number,
  poolSize: number,
): Promise<ChildProcess> {
  const taken = await fetch(`${baseURL}/api/health`).then(
    () => true,
    () => false,
  );
  if (taken) {
    throw new Error(
      `Something is running on port ${PORT} already: set PERF_LOAD_PORT to a free one.`,
    );
  }
  // What `pnpm start` runs, without the shells around it: its pid is the
  // server's, whose CPU and memory are measured.
  const server = spawn(
    process.execPath,
    [
      "--env-file-if-exists=.env.local",
      `--import=${process.cwd()}/.next/standalone/request-guard/preload.ts`,
      ".next/standalone/server.js",
    ],
    {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        // Mock providers only, whatever `.env.local` holds.
        AI_MOCK: "true",
        COMPOSIO_MOCK: "true",
        CREEM_MOCK: "true",
        ...NO_ANALYTICS,
        NODE_ENV: "production",
        NEXT_MANUAL_SIG_HANDLE: "true",
        HOSTNAME: "0.0.0.0",
        PORT: String(PORT),
        BETTER_AUTH_URL: baseURL,
        NEXT_PUBLIC_APP_URL: baseURL,
        WORKFLOW_POSTGRES_JOB_PREFIX: "load_",
        WORKFLOW_POSTGRES_WORKER_CONCURRENCY: String(concurrency),
        WORKFLOW_POSTGRES_MAX_POOL_SIZE: String(poolSize),
      },
    },
  );
  // `finally` does not run on a signal, and the server would stay.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      server.kill("SIGKILL");
      process.exit(1);
    });
  }
  for (let attempt = 0; attempt < 240; attempt++) {
    if (server.exitCode !== null) {
      throw new Error("The server did not start (its error is above).");
    }
    const up = await fetch(`${baseURL}/api/health`).then(
      (response) => response.ok,
      () => false,
    );
    if (up && server.exitCode === null) {
      return server;
    }
    await wait(250);
  }
  server.kill("SIGKILL");
  throw new Error("The server did not start within a minute.");
}

/** Every person asks `answers` times in a row, started evenly spread. */
async function runLevel(
  users: Session[],
  answers: number,
  expected: string,
  monitor: Monitor,
): Promise<Level> {
  const tabs = users.map((user) => new OpenTab(user));
  for (const tab of tabs) {
    tab.open();
  }
  await wait(1000);
  monitor.take();
  const samples: AnswerSample[] = [];
  await Promise.all(
    users.map(async (user, index) => {
      // Not all in the same moment: people are somewhere in an answer.
      await wait((index / users.length) * ANSWER_MS);
      for (let turn = 0; turn < answers; turn++) {
        samples.push(await askOnce(user, PROMPT, expected));
      }
    }),
  );
  const machine = monitor.take();
  for (const tab of tabs) {
    tab.close();
  }
  return {
    people: users.length,
    answers: samples,
    machine,
    pulls: tabs.reduce((sum, tab) => sum + tab.pulls, 0),
    pullFailures: tabs.reduce((sum, tab) => sum + tab.failures, 0),
  };
}

/** Titles, saves and retries of the last level, out of the next one's way. */
async function untilIdle(db: Client) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const { rows } = await db.query<{ busy: number }>(
      "select count(*)::int as busy from graphile_worker._private_jobs where locked_at is not null or (is_available and run_at <= now())",
    );
    if (rows[0]?.busy === 0) {
      return;
    }
    await wait(500);
  }
}

/** Other work on the machine spoils a level: give it a minute to pass. */
async function untilQuiet() {
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await machineLoad(2000)) <= LIMITS.otherCpu) {
      return;
    }
  }
  say("the machine is still busy: measuring anyway");
}

function save(run: LoadRun) {
  mkdirSync(RESULTS, { recursive: true });
  writeFileSync(`${RESULTS}/${run.label}.json`, `${JSON.stringify(run)}\n`);
  writeFileSync(`${RESULTS}/${run.label}.md`, renderRun(run));
}

interface Options {
  label: string;
  levels: number[];
  answers: number;
  concurrency: number;
  poolSize: number;
  /** A server that is running already; missing: start one. */
  target: string | undefined;
  baseURL: string;
}

function readOptions(): Options {
  const label =
    option("label") ??
    `load-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`;
  if (!/^[\w.-]+$/.test(label)) {
    throw new Error(`--label: letters, digits, "." "-" "_" only (${label})`);
  }
  const levels = (option("levels") ?? "1,10,20,30").split(",").map(Number);
  if (levels[0] !== 1) {
    throw new Error(
      "--levels: start with 1, which the others are compared with",
    );
  }
  if (!levels.every((level) => Number.isSafeInteger(level) && level > 0)) {
    throw new Error("--levels: whole numbers above 0, separated by commas");
  }
  const concurrency = count("worker-concurrency", 20);
  const target = option("target");
  return {
    label,
    levels,
    answers: count("answers", 2),
    concurrency,
    poolSize: count("pool", concurrency + 2),
    target,
    baseURL: checkTarget(
      target ?? `http://localhost:${PORT}`,
      option("allow-host"),
    ),
  };
}

/**
 * Everything the run writes to is on this machine: thousands of rows, and a
 * confirmation email per person.
 */
function checkLocalServices(urls: Record<string, string>) {
  for (const [name, url] of Object.entries(urls)) {
    if (!isLoopback(url)) {
      throw new Error(`${name} is not on this machine: use local services.`);
    }
  }
}

/** Whether the browser bundle holds `value` (public settings are baked in). */
function builtWith(value: string): boolean {
  return spawnSync("grep", ["-rqF", "--", value, ".next/static"]).status === 0;
}

/** Builds (unless told not to) and starts the server to be loaded. */
async function ownServer(
  db: Client,
  analyticsKey: string | undefined,
  { baseURL, concurrency, poolSize }: Options,
): Promise<ChildProcess> {
  if (!flag("no-build")) {
    execFileSync("pnpm", ["build"], {
      stdio: "inherit",
      env: { ...process.env, ...NO_ANALYTICS },
    });
  } else if (!existsSync(".next/BUILD_ID")) {
    throw new Error("No production build: leave out --no-build.");
  } else if (analyticsKey && builtWith(analyticsKey)) {
    throw new Error(
      "This build sends analytics: leave out --no-build to make one that does not.",
    );
  }
  await checkConnections(db, poolSize);
  return startServer(baseURL, concurrency, poolSize);
}

/**
 * One answer before the others. It warms the server up, and proves that the
 * mock answers: with a real model behind it this is the only call made.
 */
async function proveMock(first: Session | undefined, expected: string) {
  const probe = first && (await askOnce(first, PROMPT, expected));
  if (!probe?.ok) {
    throw new Error(
      `The first answer is not the mock model's (${probe?.reason}). Nothing more was sent.`,
    );
  }
}

function newRun(options: Options): LoadRun {
  const git = (...args: string[]) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  return {
    label: options.label,
    date: new Date().toISOString(),
    commit: git("rev-parse", "--short", "HEAD"),
    dirty: git("status", "--porcelain", "--", "src").length > 0,
    workerConcurrency: options.target ? null : options.concurrency,
    poolSize: options.target ? null : options.poolSize,
    machine: {
      cpus: cpus().length,
      model: cpus()[0]?.model ?? "unknown",
      memoryGb: Math.round(totalmem() / 1024 ** 3),
    },
    levels: [],
  };
}

/** Says how the level just run went; whether it broke. */
function judge(run: LoadRun): boolean {
  const summaries = run.levels.map(summarizeLevel);
  const last = summaries.at(-1);
  if (!last) {
    return false;
  }
  const alone = summaries.find(({ people }) => people === 1);
  const problems = problemsOf(last, alone);
  const busy =
    last.otherCpu > LIMITS.otherCpu
      ? ` (other work took ${last.otherCpu.toFixed(1)} cores)`
      : "";
  say(`${last.people} people: ${problems.join("; ") || "holds"}${busy}`);
  return problems.length > 0;
}

async function main() {
  const options = readOptions();
  const { levels, baseURL } = options;
  const db = await database();
  const { env } = await import("../../src/env.ts");
  checkLocalServices({
    DATABASE_URL: env.DATABASE_URL,
    WORKFLOW_POSTGRES_URL:
      process.env.WORKFLOW_POSTGRES_URL ?? env.DATABASE_URL,
    SMTP_HOST: `smtp://${env.SMTP_HOST}`,
  });
  let server: ChildProcess | undefined;
  let monitor: Monitor | undefined;
  try {
    if (!options.target) {
      server = await ownServer(db, env.NEXT_PUBLIC_POSTHOG_KEY, options);
    }
    const expected = scriptFor({
      scenario: "realistic",
      afterTool: false,
      denied: false,
      messageCount: 1,
      attachments: [],
      toolResult: "",
    }).chunks.join("");
    say(`signing in ${Math.max(...levels)} people`);
    const users = await signedInUsers(baseURL, Math.max(...levels));
    await proveMock(users[0], expected);
    await untilIdle(db);

    const run = newRun(options);
    monitor = new Monitor({
      db,
      baseURL,
      database: new URL(env.DATABASE_URL).pathname.slice(1),
      serverPid: server?.pid,
    });
    monitor.start();
    let brokenInARow = 0;
    for (const people of levels) {
      await untilQuiet();
      run.levels.push(
        await runLevel(
          users.slice(0, people),
          options.answers,
          expected,
          monitor,
        ),
      );
      save(run);
      brokenInARow = judge(run) ? brokenInARow + 1 : 0;
      if (brokenInARow === 2 && !flag("all")) {
        break;
      }
      await untilIdle(db);
    }
    say(`wrote ${RESULTS}/${options.label}.md`);
    console.info(`\n${renderRun(run)}`);
  } finally {
    monitor?.stop();
    server?.kill("SIGTERM");
    await db.end();
  }
}

const render = option("render");
if (render) {
  const run = JSON.parse(
    readFileSync(`${RESULTS}/${render}.json`, "utf8"),
  ) as LoadRun;
  writeFileSync(`${RESULTS}/${render}.md`, renderRun(run));
} else {
  await main();
}
