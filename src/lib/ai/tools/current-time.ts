import { FatalError } from "workflow";
import { runTool } from "./run-tool";
import type { CurrentTimeInput, CurrentTimeOutput } from "./schemas";

/*
 * Example of a read-only tool: the current date and time in a time zone.
 * The pattern to copy: a `"use step"` function (durable, retried, recorded)
 * whose body is `runTool(...)` around a pure function.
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

export async function getCurrentTimeStep(
  input: CurrentTimeInput,
  options: { toolCallId: string },
): Promise<CurrentTimeOutput> {
  "use step";
  return runTool("getCurrentTime", input, options.toolCallId, async () => {
    try {
      return currentTime(input.timeZone, new Date());
    } catch (error) {
      // A bad zone will not get better on retry: fail the call at once and
      // let the model see the error.
      throw new FatalError(
        error instanceof Error ? error.message : "Unknown time zone.",
      );
    }
  });
}
