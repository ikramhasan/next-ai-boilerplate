/*
 * What the load test may be pointed at. It floods a server with chat turns:
 * at the wrong address that is an outage, and at one with a real model
 * behind it a bill.
 */

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLoopback(url: string): boolean {
  return LOOPBACK.has(new URL(url).hostname);
}

/**
 * The origin to load, or an error saying why not. Anything that is not this
 * machine must be named twice: as the target, and in `--allow-host`.
 */
export function checkTarget(target: string, allowHost?: string): string {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    throw new Error(`--target: not a URL (${target})`);
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`--target: http or https only (${target})`);
  }
  if (!isLoopback(url.origin) && url.host !== allowHost) {
    throw new Error(
      `Refusing to load ${url.host}: it is not this machine. If it is yours, runs AI_MOCK=true and serves nobody else, add --allow-host ${url.host}`,
    );
  }
  return url.origin;
}

/** Postgres connections one server process may open (docs/deployment.md). */
export function connectionsNeeded(poolSize: number): number {
  // The app's pool, the workflow pool, two or three LISTEN connections.
  return 10 + poolSize + 3;
}
