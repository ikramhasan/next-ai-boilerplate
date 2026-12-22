import "server-only";
import type { PostHog } from "posthog-node";
import { type LogSink, setLogSink } from "@/lib/log";
import { describeLogArg, isUnnamed, redactText, WITHHOLD } from "./redact";
import { analyticsClient } from "./server";

/*
 * Where `src/lib/log.ts` goes besides the console: PostHog's logs, and its
 * error tracking when `log.error` was given an `Error`. Installed once, at
 * server startup.
 */

/** `[billing] event…` → `billing`. */
function areaOf(message: string): string {
  return /^\[([\w-]+)\]/.exec(message)?.[1] ?? "app";
}

const forward: LogSink = (level, message, args, userId) => {
  const client = analyticsClient();
  if (!client) {
    return;
  }
  if (userId === null) {
    // Out of the request this connection was opened in.
    client.withContext({}, () => send(client, level, message, args), {
      fresh: true,
    });
    return;
  }
  send(client, level, message, args, userId);
};

function send(
  client: PostHog,
  level: Parameters<LogSink>[0],
  message: string,
  args: readonly unknown[],
  userId?: string,
) {
  const area = areaOf(message);
  const body = redactText(message);
  client.captureLog({
    level,
    body,
    attributes: {
      area,
      ...(userId ? { posthogDistinctId: userId } : {}),
      ...(args.length > 0
        ? { detail: args.map(describeLogArg).join(" ") }
        : {}),
    },
  });
  const error = args.find((arg) => arg instanceof Error);
  if (level === "error" && error) {
    client.captureException(error, {
      ...(userId ? { distinctId: userId } : {}),
      properties: { area, log: body, [WITHHOLD]: isUnnamed(error) },
    });
  }
}

export function installLogSink(): void {
  setLogSink(forward);
}

/** Errors Next.js caught itself (rendering, an unwrapped route). */
export function reportRequestError(
  error: unknown,
  facts: { routePath: string; routeType: string; method: string },
): void {
  analyticsClient()?.captureException(error, {
    properties: {
      [WITHHOLD]: isUnnamed(error),
      area: "next",
      route: facts.routePath,
      route_type: facts.routeType,
      method: facts.method,
    },
  });
}
