import { FatalError } from "workflow";
import { runTool } from "./run-tool";
import type { CurrentTimeInput, CurrentTimeOutput } from "./schemas";

/*
 * Example of a read-only tool: the current date and time in a time zone.
 * The pattern to copy: a `"use step"` function (durable, retried, recorded)
 * whose body is `runTool(...)` around a pure function.
 *
 * Without a zone in the input it uses the user's own, which the browser
 * reported when the turn started (`run.time_zone`, via `ToolContext`), or
 * UTC when that is unknown; `userTimeZone` in the output tells the model
 * which.
 */

/** Pure: the time at `now` in `timeZone`. Throws on an unknown zone. */
export function currentTime(timeZone: string, now: Date): CurrentTimeOutput {
  let local: string;
  let utcOffset: string;
  try {
    local = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      dateStyle: "full",
      timeStyle: "short",
    }).format(now);
    utcOffset =
      new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "longOffset" })
        .formatToParts(now)
        .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  } catch {
    throw new RangeError(`Unknown time zone "${timeZone}".`);
  }
  return { timeZone, iso: now.toISOString(), local, utcOffset };
}

/**
 * Pure: the time in the zone the model asked for, else the user's, else
 * UTC, and whether that zone is the user's.
 */
export function currentTimeFor(
  requested: string | undefined,
  userZone: string | null,
  now: Date,
): CurrentTimeOutput {
  const zone = requested ?? userZone ?? "UTC";
  const result = currentTime(zone, now);
  return {
    ...result,
    userTimeZone: userZone !== null && sameZone(result.timeZone, userZone),
  };
}

function sameZone(a: string, b: string): boolean {
  const canonical = (zone: string) =>
    new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions()
      .timeZone;
  return canonical(a) === canonical(b);
}

export async function getCurrentTimeStep(
  input: CurrentTimeInput,
  options: { toolCallId: string },
): Promise<CurrentTimeOutput> {
  "use step";
  return runTool(
    "getCurrentTime",
    input,
    options.toolCallId,
    async (context) => {
      try {
        return currentTimeFor(input.timeZone, context.timeZone, new Date());
      } catch (error) {
        // A bad zone will not get better on retry: fail the call at once and
        // let the model see the error.
        throw new FatalError(
          error instanceof Error ? error.message : "Unknown time zone.",
        );
      }
    },
  );
}
