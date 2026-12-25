import { readdirSync, readFileSync } from "node:fs";
import type { Client } from "pg";

/*
 * What the server is doing while it is loaded, once a second: CPU and
 * memory of the server process and of Postgres (Linux only: read from
 * /proc), CPU everything else on the machine takes, connections, the job
 * queue, and how long a request that needs nothing waits for the event loop.
 */

export interface MachineSample {
  /** CPU in cores (1 = one core busy). */
  serverCpu: number;
  postgresCpu: number;
  /** This script. */
  clientCpu: number;
  /** Everything else running on the machine. */
  otherCpu: number;
  serverMemoryMb: number;
  /** Connections to this database, the monitor's own left out. */
  connections: number;
  /** Turns and steps being run, and those waiting for a free worker. */
  jobsRunning: number;
  jobsWaiting: number;
  /** `/api/health`: no database, so the wait is the event loop's. */
  healthMs: number;
}

/** Linux counts process CPU time in ticks of 10 ms. */
const TICKS_PER_SECOND = 100;
const PAGE_BYTES = 4096;

function read(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

/** User and system ticks a process has used. */
function processTicks(pid: number | string): number {
  const stat = read(`/proc/${pid}/stat`);
  if (!stat) {
    return 0;
  }
  // The name (second field) may hold spaces: count from after it.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return Number(fields[11]) + Number(fields[12]);
}

function memoryMb(pid: number): number {
  const pages = Number(read(`/proc/${pid}/statm`)?.split(" ")[1] ?? 0);
  return (pages * PAGE_BYTES) / 1024 ** 2;
}

/** Busy ticks of the whole machine. */
function machineTicks(): number {
  const line = read("/proc/stat")?.split("\n")[0] ?? "";
  const [user = 0, nice = 0, system = 0, , , irq = 0, softirq = 0] = line
    .split(/\s+/)
    .slice(1)
    .map(Number);
  return user + nice + system + irq + softirq;
}

/** The Postgres backends serving `database` (their title names it). */
function backendPids(database: string): string[] {
  return readdirSync("/proc").filter((pid) => {
    if (!/^\d+$/.test(pid)) {
      return false;
    }
    const title = read(`/proc/${pid}/cmdline`) ?? "";
    return (
      title.startsWith("postgres: ") && title.split(" ").includes(database)
    );
  });
}

/** Cores kept busy on this machine for `ms`, this process left out. */
export async function machineLoad(ms: number): Promise<number> {
  const before = machineTicks() - processTicks(process.pid);
  await new Promise((resolve) => setTimeout(resolve, ms));
  const after = machineTicks() - processTicks(process.pid);
  return (after - before) / TICKS_PER_SECOND / (ms / 1000);
}

interface Ticks {
  at: number;
  server: number;
  client: number;
  machine: number;
  backends: Map<string, number>;
}

export class Monitor {
  private samples: MachineSample[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private previous: Ticks | null = null;
  private readonly options: {
    db: Client;
    baseURL: string;
    database: string;
    /** Missing for a server this script did not start: no CPU or memory. */
    serverPid?: number | undefined;
  };

  constructor(options: Monitor["options"]) {
    this.options = options;
  }

  start() {
    const tick = async () => {
      const sample = await this.sample().catch(() => null);
      if (sample) {
        this.samples.push(sample);
      }
      this.timer = setTimeout(tick, 1000);
    };
    this.timer = setTimeout(tick, 0);
  }

  stop() {
    clearTimeout(this.timer);
  }

  /** The samples since the last call. */
  take(): MachineSample[] {
    const taken = this.samples;
    this.samples = [];
    return taken;
  }

  private ticks(): Ticks {
    return {
      at: performance.now(),
      server: this.options.serverPid ? processTicks(this.options.serverPid) : 0,
      client: processTicks(process.pid),
      machine: machineTicks(),
      backends: new Map(
        backendPids(this.options.database).map((pid) => [
          pid,
          processTicks(pid),
        ]),
      ),
    };
  }

  private cpu() {
    const now = this.ticks();
    const before = this.previous;
    this.previous = now;
    if (!before) {
      return null;
    }
    const cores = (ticks: number) =>
      ticks / TICKS_PER_SECOND / ((now.at - before.at) / 1000);
    let postgres = 0;
    for (const [pid, ticks] of now.backends) {
      postgres += Math.max(0, ticks - (before.backends.get(pid) ?? 0));
    }
    const server = now.server - before.server;
    const client = now.client - before.client;
    const machine = now.machine - before.machine;
    return {
      serverCpu: cores(server),
      postgresCpu: cores(postgres),
      clientCpu: cores(client),
      otherCpu: Math.max(0, cores(machine - server - postgres - client)),
    };
  }

  private async health(): Promise<number> {
    const started = performance.now();
    await (await fetch(`${this.options.baseURL}/api/health`)).arrayBuffer();
    return performance.now() - started;
  }

  private async sample(): Promise<MachineSample | null> {
    const cpu = this.cpu();
    const [healthMs, { rows }] = await Promise.all([
      this.health(),
      this.options.db.query<{
        connections: number;
        running: number;
        waiting: number;
      }>(`select
        (select count(*)::int from pg_stat_activity
          where datname = current_database() and pid <> pg_backend_pid()
            and backend_type = 'client backend') as connections,
        count(*) filter (where locked_at is not null)::int as running,
        count(*) filter (where is_available and run_at <= now())::int as waiting
        from graphile_worker._private_jobs`),
    ]);
    const row = rows[0];
    if (!(cpu && row)) {
      return null;
    }
    return {
      ...cpu,
      serverMemoryMb: this.options.serverPid
        ? memoryMb(this.options.serverPid)
        : 0,
      connections: row.connections,
      jobsRunning: row.running,
      jobsWaiting: row.waiting,
      healthMs,
    };
  }
}
