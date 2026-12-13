import "server-only";
import { createHash } from "node:crypto";
import { db } from "@/db/client";
import { traceEvent } from "@/db/schema/chat";

type Loose = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toolCallIdOf(event: Loose): string | null {
  const call = event.toolCall;
  if (typeof call === "object" && call !== null) {
    return text((call as Loose).toolCallId);
  }
  return text(event.toolCallId);
}

/** Store one telemetry event of a chat run; a redelivered one is ignored. */
export async function insertTraceEvent(input: {
  runId: string;
  type: string;
  event: Loose;
  data: Loose;
  bytes: number;
}): Promise<void> {
  const { event } = input;
  const timestamp =
    typeof event.timestamp === "number" ? event.timestamp : Date.now();
  const stepNumber =
    typeof event.stepNumber === "number" ? event.stepNumber : null;
  const callId = text(event.callId);
  const toolCallId = toolCallIdOf(event);
  const dedupeKey = createHash("sha256")
    .update(
      [input.runId, input.type, timestamp, stepNumber, callId, toolCallId].join(
        "|",
      ),
    )
    .digest("base64url");
  await db
    .insert(traceEvent)
    .values({
      runId: input.runId,
      type: input.type,
      occurredAt: new Date(timestamp),
      stepNumber,
      callId,
      toolCallId,
      dedupeKey,
      data: input.data,
      bytes: input.bytes,
    })
    .onConflictDoNothing({ target: traceEvent.dedupeKey });
}
