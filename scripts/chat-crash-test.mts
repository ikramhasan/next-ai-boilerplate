/*
 * Crash recovery of the durable chat, end to end (not part of CI).
 *
 *   pnpm services:up && pnpm db:setup && pnpm build
 *   pnpm chat:crash-test [iterations]     (default 3)
 *
 * Each iteration starts the production server, starts a slow answer
 * (mock model, `mock:slow`), `kill -9`s the whole server mid-stream,
 * starts it again, reconnects the way the browser would (retrying until the
 * server is back), and checks: exactly one assistant message, completed,
 * with the full text, identical to what the reconnected client assembled,
 * and usage rows whose totals match the run. Needs AI_MOCK=true.
 *
 * Runs on plain Node (type stripping); it reuses the e2e helpers.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  assemble,
  ChatClient,
  database,
  plain,
  signIn,
  storedMessage,
  textOf,
  waitForIdle,
} from "../e2e/chat-helpers.mts";
import { scriptFor } from "../src/lib/ai/mock/scenarios.ts";

const PORT = 3949;
const BASE = `http://localhost:${PORT}`;
const iterations = Number(process.argv[2] ?? 3);
const cutPoints = [6, 25, 50, 12, 40];

if (!existsSync(".next/BUILD_ID")) {
  console.error("No production build: run `pnpm build` first.");
  process.exit(1);
}

function log(message: string) {
  console.info(`${new Date().toISOString().slice(11, 23)} ${message}`);
}

function startServer(): ChildProcess {
  // Its own process group, so kill -9 takes every process of the server.
  return spawn(
    "env",
    [
      `PORT=${PORT}`,
      // Its own queue: a `pnpm dev` on the same database must not pick up
      // (and so rescue) the killed server's runs.
      "WORKFLOW_POSTGRES_JOB_PREFIX=crash_test_",
      // The test checks the mock's script; never let a real key in
      // `.env.local` send these turns to Claude.
      "AI_MOCK=true",
      `BETTER_AUTH_URL=${BASE}`,
      `NEXT_PUBLIC_APP_URL=${BASE}`,
      "pnpm",
      "start",
    ],
    { detached: true, stdio: ["ignore", "ignore", "inherit"] },
  );
}

async function waitForHealth(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) {
        return;
      }
    } catch {
      // Not up yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("server did not start");
}

function kill9(server: ChildProcess) {
  if (server.pid) {
    process.kill(-server.pid, "SIGKILL");
  }
}

/** Reconnect like the browser's retrying fetch: until the server answers. */
async function reconnectWithRetry(
  chat: ChatClient,
  chatId: string,
  runId: string,
  startIndex: number,
) {
  for (let attempt = 1; attempt <= 120; attempt++) {
    try {
      const result = await chat.reconnect(chatId, { runId, startIndex });
      if (result.status === 200 && result.finished) {
        return { result, attempts: attempt };
      }
    } catch {
      // Connection refused while the server is down.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("could not reconnect");
}

const db = await database();
let server = startServer();
await waitForHealth();
const chat = new ChatClient(await signIn(db, BASE, "crash"));
const expected = scriptFor({
  scenario: "slow",
  afterTool: false,
  denied: false,
  messageCount: 1,
  attachments: [],
  toolResult: "",
}).chunks.join("");

const outcomes: string[] = [];
for (let iteration = 1; iteration <= iterations; iteration++) {
  const chatId = crypto.randomUUID();
  const cutAfter = cutPoints[(iteration - 1) % cutPoints.length] ?? 10;
  const first = await chat.send(chatId, "Crash test mock:slow", { cutAfter });
  const runId = first.headers.get("x-workflow-run-id") ?? "";
  const messageId = first.headers.get("x-message-id") ?? "";
  log(`#${iteration} run ${runId}: ${first.chunks.length} chunks, kill -9`);
  const killedAt = Date.now();
  kill9(server);
  await new Promise((resolve) => setTimeout(resolve, 500));
  server = startServer();
  await waitForHealth();
  log(`#${iteration} server back after ${Date.now() - killedAt} ms`);

  const { result, attempts } = await reconnectWithRetry(
    chat,
    chatId,
    runId,
    first.chunks.length,
  );
  const live = await assemble([...first.chunks, ...result.chunks]);
  await waitForIdle(db, chatId, 180_000);
  const recoveredMs = Date.now() - killedAt;

  const problems: string[] = [];
  const stored = await storedMessage(db, messageId);
  const { rows: assistants } = await db.query(
    "select count(*)::int as count from message where chat_id = $1 and role = 'assistant'",
    [chatId],
  );
  if (assistants[0]?.count !== 1) {
    problems.push(`${assistants[0]?.count} assistant messages`);
  }
  if (stored.status !== "completed") {
    problems.push(`status ${stored.status}`);
  }
  if (textOf(stored) !== expected) {
    problems.push("text differs from the script");
  }
  if (!isDeepStrictEqual(stored.parts, plain(live)?.parts)) {
    problems.push("stored parts differ from the reconnected client's");
  }
  const { rows: calls } = await db.query(
    "select purpose, kept, total_tokens, cost_nano_usd from model_call where run_id = $1",
    [runId],
  );
  const { rows: runs } = await db.query(
    "select status, total_tokens, model_calls from run where id = $1",
    [runId],
  );
  const kept = calls.filter((call) => call.purpose === "chat" && call.kept);
  if (kept.length !== 1) {
    problems.push(`${kept.length} kept chat calls`);
  }
  const total = calls.reduce((sum, call) => sum + Number(call.total_tokens), 0);
  if (
    Number(runs[0]?.total_tokens) !== total ||
    runs[0]?.model_calls !== calls.length
  ) {
    problems.push("run totals do not match its calls");
  }
  const verdict =
    problems.length === 0 ? "OK" : `FAILED: ${problems.join("; ")}`;
  const line = `#${iteration} cut after ${cutAfter} chunks: ${verdict} (recovered in ${recoveredMs} ms, ${attempts} reconnect attempts, ${calls.length} billed calls: ${calls.map((call) => (call.purpose === "chat" && !call.kept ? "chat/discarded" : call.purpose)).join(", ")})`;
  log(line);
  outcomes.push(line);
}

kill9(server);
await db.end();
console.info(`\n${outcomes.join("\n")}`);
const failed = outcomes.filter((line) => line.includes("FAILED")).length;
console.info(`\n${iterations - failed}/${iterations} recovered correctly.`);
process.exit(failed === 0 ? 0 : 1);
