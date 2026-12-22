/*
 * The app's log. Use it instead of `console` (Biome insists):
 *
 *   log.error("[billing] the provider call failed", error);
 *
 * Every line goes to the console (on the server, the container's log). With
 * analytics on it also goes to a sink (`src/lib/analytics/`): a log record,
 * and an exception when an `Error` is among the arguments of `log.error`.
 * Text that may quote a conversation or a provider's answer is for the
 * console alone: wrap it in `localOnly`.
 *
 * No imports, on purpose: chat steps and other modules reachable from a
 * `"use workflow"` file use it, and nothing there may import server code.
 * The sink is found on `globalThis` because Next.js bundles this module
 * more than once in one process.
 */

type LogLevel = "info" | "warn" | "error";

export type LogSink = (
  level: LogLevel,
  message: string,
  args: readonly unknown[],
  /** Null: nobody. Undefined: whoever the request is for. */
  userId?: string | null,
) => void;

const SINK = Symbol.for("app.log-sink");

type SinkHolder = { [SINK]?: LogSink | undefined };

export function setLogSink(sink: LogSink | undefined): void {
  (globalThis as SinkHolder)[SINK] = sink;
}

class LocalOnly {
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
}

/** Printed on the console, never sent to the sink. */
export function localOnly(text: string): unknown {
  return new LocalOnly(text);
}

class AboutUser {
  readonly userId: string | null;
  constructor(userId: string | null) {
    this.userId = userId;
  }
}

/**
 * Whose work a line is about, for code that runs outside the user's request
 * (a chat step): the sink links the error to them. Not printed.
 */
export function aboutUser(userId: string): unknown {
  return new AboutUser(userId);
}

/**
 * For a line about the server itself, logged from a connection or timer
 * that some user's request happened to open: it is about nobody.
 */
export function aboutNobody(): unknown {
  return new AboutUser(null);
}

function write(level: LogLevel, message: string, args: readonly unknown[]) {
  const about = args.find((arg) => arg instanceof AboutUser);
  const rest = args.filter((arg) => !(arg instanceof AboutUser));
  console[level](
    message,
    ...rest.map((arg) => (arg instanceof LocalOnly ? arg.text : arg)),
  );
  try {
    (globalThis as SinkHolder)[SINK]?.(
      level,
      message,
      rest.filter((arg) => !(arg instanceof LocalOnly)),
      about?.userId,
    );
  } catch {
    // Telemetry never breaks what it watches.
  }
}

export const log = {
  info: (message: string, ...args: unknown[]) => write("info", message, args),
  warn: (message: string, ...args: unknown[]) => write("warn", message, args),
  error: (message: string, ...args: unknown[]) => write("error", message, args),
};
