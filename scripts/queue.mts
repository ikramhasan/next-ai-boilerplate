/*
 * node scripts/queue.mts <command> [args...]
 *
 * Runs a heavy command (a production build, the end-to-end or integration
 * suite) when this machine has room for it. Several checkouts of this
 * repository are often worked on at once, and three builds side by side on
 * one laptop swap, time out and have to run again.
 *
 * A place in the queue is a local port the process holds while its command
 * runs: the system frees it however the process ends, so there is no stale
 * lock to clean up. Whoever connects is told what is running.
 *
 * CI machines have one job each and never wait. HEAVY_QUEUE=off turns it off;
 * a command started by one that has a place (the build inside `pnpm
 * test:e2e`) runs at once.
 */
import { spawn } from "node:child_process";
import { connect, createServer, type Server } from "node:net";
import { availableParallelism, constants, totalmem } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { MAX_PLACES, placesFor } from "./queue-places.mts";

const FIRST_PORT = 47_610;
const GREETING = "next-ai-boilerplate queue: ";
/** Then it runs anyway: a slow run is better than none. */
const MAX_WAIT_MS = 30 * 60_000;
const POLL_MS = 1000;

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/queue.mts <command> [args...]");
  process.exit(2);
}

/** Takes the port, or null when another process has it. */
function hold(port: number): Promise<Server | null> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      socket.on("error", () => socket.destroy());
      socket.end(`${GREETING}${command} ${args.join(" ")} (${process.cwd()})`);
    });
    server.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" ? resolve(null) : reject(error),
    );
    server.listen({ port, host: "127.0.0.1", exclusive: true }, () =>
      resolve(server),
    );
  });
}

/** What the queue's process on this port runs; null when it is not ours. */
function holder(port: number): Promise<string | null> {
  return new Promise((resolve) => {
    let text = "";
    const socket = connect({ port, host: "127.0.0.1" });
    const done = () => {
      socket.destroy();
      resolve(
        text.startsWith(GREETING) ? text.slice(GREETING.length).trim() : null,
      );
    };
    socket.setTimeout(2000, done);
    socket.on("data", (chunk) => {
      text += chunk;
    });
    socket.on("error", done);
    socket.on("end", done);
  });
}

async function takePlace(): Promise<Server | null> {
  const places = placesFor(availableParallelism(), totalmem());
  const giveUpAt = Date.now() + MAX_WAIT_MS;
  let told = false;
  while (Date.now() < giveUpAt) {
    const running: string[] = [];
    // A port some other program uses is no place: look further along.
    for (let port = FIRST_PORT; port < FIRST_PORT + MAX_PLACES * 2; port++) {
      const server = await hold(port);
      if (server) {
        return server;
      }
      const other = await holder(port);
      if (other !== null) {
        running.push(other);
      }
      if (running.length >= places) {
        break;
      }
    }
    if (!told) {
      told = true;
      console.error(
        `Waiting for a place (HEAVY_QUEUE=off to skip). Running now:\n${running.map((line) => `  ${line}`).join("\n")}`,
      );
    }
    await sleep(POLL_MS);
  }
  console.error("Waited 30 minutes for a place: running anyway.");
  return null;
}

const queued = !(process.env.CI || process.env.HEAVY_QUEUE);
const place = queued ? await takePlace() : null;

const child = spawn(command, args, {
  stdio: "inherit",
  env: { ...process.env, HEAVY_QUEUE: "off" },
});
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => child.kill(signal));
}
child.on("error", (error) => {
  console.error(error.message);
  process.exit(127);
});
child.on("exit", (code, signal) => {
  place?.close();
  process.exit(code ?? 128 + (signal ? constants.signals[signal] : 0));
});
