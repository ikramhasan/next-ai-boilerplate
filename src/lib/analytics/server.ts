import "server-only";
import { type BeforeSpanSendFn, PostHog } from "posthog-node";
import { analyticsConfig } from "./config";
import type { ServerEvents } from "./events";
import { redactException } from "./redact";

/*
 * The server's analytics client. One per process, on `globalThis`: Next.js
 * bundles this module into the instrumentation hook and the routes apart.
 * Everything here queues in memory and returns at once; nothing throws, and
 * all of it does nothing while analytics is off. Billing events do not go
 * this way (`outbox.ts`): a crash would lose them.
 */

const CLIENT = Symbol.for("app.analytics-client");
type Holder = { [CLIENT]?: PostHog | undefined };

const SERVICE_NAME = "app";

/** A scheduled task that found nothing to do, every minute, is no news. */
const IDLE_TASK_MS = 100;

const cleanSpan: BeforeSpanSendFn = (span) => {
  const failed = span.status?.code === "error";
  if (
    !failed &&
    span.name.startsWith("task ") &&
    span.endTime - span.startTime < IDLE_TASK_MS
  ) {
    return null;
  }
  if (span.status?.message) {
    span.status.message = "";
  }
  // A span's events are the errors it saw: error tracking has them, cleaned.
  span.events = [];
  return span;
};

/** Time a piece of server work. The name has no ids and no user text. */
export function traced<T>(name: string, work: () => Promise<T>): Promise<T> {
  const client = analyticsClient();
  return client ? client.withSpan(name, () => work()) : work();
}

export function analyticsClient(): PostHog | null {
  const config = analyticsConfig();
  if (!config) {
    return null;
  }
  const holder = globalThis as Holder;
  if (!holder[CLIENT]) {
    const client = new PostHog(config.key, {
      host: config.host,
      // Feature flags are not used on the server: nothing to poll.
      enableLocalEvaluation: false,
      enableExceptionAutocapture: true,
      // The server's own address says nothing about the user.
      disableGeoip: true,
      logs: { serviceName: SERVICE_NAME },
      traces: { serviceName: SERVICE_NAME, beforeSpanSend: cleanSpan },
      beforeSend: (event) =>
        event?.event === "$exception"
          ? { ...event, properties: redactException(event.properties ?? {}) }
          : event,
    });
    // To the console only: through `log` a failing provider would feed
    // itself its own failures.
    client.on("error", (error: unknown) => {
      console.warn("[analytics] delivery failed", String(error).slice(0, 300));
    });
    holder[CLIENT] = client;
  }
  return holder[CLIENT] ?? null;
}

/** A product event of a signed-in user (`userId` from the session). */
export function track<Name extends keyof ServerEvents>(
  userId: string,
  event: Name,
  properties: ServerEvents[Name],
): void {
  analyticsClient()?.capture({ distinctId: userId, event, properties });
}

type Feature = ServerEvents["feature_used"]["feature"];

const FEATURE_WINDOW_MS = 10 * 60_000;
const MAX_REMEMBERED = 10_000;
const lastUsed = new Map<string, number>();

/**
 * That the user used a feature: at most one event per ten minutes each, so
 * a search typed letter by letter is one use.
 */
export function trackFeature(userId: string, feature: Feature): void {
  if (!analyticsConfig()) {
    return;
  }
  const key = `${userId}:${feature}`;
  const now = Date.now();
  if (now - (lastUsed.get(key) ?? 0) < FEATURE_WINDOW_MS) {
    return;
  }
  if (lastUsed.size >= MAX_REMEMBERED) {
    lastUsed.clear();
  }
  lastUsed.set(key, now);
  track(userId, "feature_used", { feature });
}

/** Facts about the user, shown on their person. */
export function setPerson(
  userId: string,
  facts: { email?: string; locale?: string | null; plan?: string },
  once: { signed_up_at?: string } = {},
): void {
  analyticsClient()?.identify({
    distinctId: userId,
    properties: { $set: facts, $set_once: once },
  });
}

const SESSION_HEADER = "x-posthog-session-id";
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

/**
 * Run a request's work so that every event, error and log line in it names
 * the signed-in user and the browser session it came from (which links it
 * to the recording), as one span called `name`. The session id is the
 * browser's word and only a label.
 */
export function withAnalyticsUser<T>(
  userId: string,
  headers: Headers,
  name: string,
  work: () => Promise<T>,
  /** Told about a failure while the context is still in force. */
  onError: (error: unknown) => void,
): Promise<T> {
  const observed = async () => {
    try {
      return await work();
    } catch (error) {
      onError(error);
      throw error;
    }
  };
  const client = analyticsClient();
  if (!client) {
    return observed();
  }
  const sessionId = headers.get(SESSION_HEADER);
  return client.withContext(
    {
      distinctId: userId,
      ...(sessionId && UUID.test(sessionId) ? { sessionId } : {}),
    },
    () => client.withSpan(name, observed),
  );
}

/** Send what is queued, then stop. For the server's shutdown. */
export async function closeAnalytics(timeoutMs = 3000): Promise<void> {
  // Kept where it is: a later line must not start a second client.
  await (globalThis as Holder)[CLIENT]?.shutdown(timeoutMs);
}
