import type { Telemetry } from "ai";
import { log } from "@/lib/log";

/*
 * The AI SDK telemetry sink for chat turns, registered once per server
 * process (`src/server-startup.ts`). For durable runs the SDK reports
 * the run's lifecycle once, when the run ends, with each event's original
 * timestamp. Each event becomes a `trace_event` row: its type, time, ids
 * and a capped summary (no prompts or outputs; those are stored as
 * messages and tool calls).
 */

const EVENTS = [
  "onStart",
  "onStepStart",
  "onLanguageModelCallStart",
  "onLanguageModelCallEnd",
  "onToolExecutionStart",
  "onToolExecutionEnd",
  "onStepEnd",
  "onEnd",
  "onAbort",
  "onError",
] as const;

type TraceEventType = (typeof EVENTS)[number];

const MAX_DATA_BYTES = 4096;
const MAX_STRING = 300;

type Loose = Record<string, unknown>;

function isRecord(value: unknown): value is Loose {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The run id the chat turn puts in its runtime context. */
export function runIdOf(event: Loose): string | null {
  const candidates = [
    (event.durableContext as Loose | undefined)?.runtimeContext,
    event.runtimeContext,
  ];
  for (const context of candidates) {
    if (isRecord(context) && typeof context.runId === "string") {
      return context.runId;
    }
  }
  return null;
}

function shallow(value: unknown, depth: number): unknown {
  if (typeof value === "string") {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return value;
  }
  if (value instanceof Error) {
    return { name: value.name, message: shallow(value.message, 0) };
  }
  if (depth <= 0) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return { count: value.length };
  }
  if (isRecord(value)) {
    const out: Loose = {};
    for (const [key, entry] of Object.entries(value)) {
      const summarized = shallow(entry, depth - 1);
      if (summarized !== undefined) {
        out[key] = summarized;
      }
    }
    return out;
  }
  return undefined;
}

// Payload fields: summarised as sizes, never stored.
const PAYLOAD_KEYS = new Set([
  "messages",
  "prompt",
  "content",
  "text",
  "reasoning",
  "reasoningText",
  "input",
  "output",
  "toolResults",
  "toolCalls",
  "steps",
  "response",
  "request",
  "files",
  "sources",
  "tools",
  "instructions",
  "system",
]);

function jsonSize(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value) ?? "");
  } catch {
    return 0;
  }
}

/** A bounded, payload-free summary of one telemetry event. */
export function summarizeEvent(event: Loose): Loose {
  const data: Loose = {};
  const sizes: Loose = {};
  for (const [key, value] of Object.entries(event)) {
    if (key === "durableContext" || key === "runtimeContext") {
      continue;
    }
    if (PAYLOAD_KEYS.has(key)) {
      sizes[key] = jsonSize(value);
      continue;
    }
    const summarized = shallow(value, 2);
    if (summarized !== undefined) {
      data[key] = summarized;
    }
  }
  if (Object.keys(sizes).length > 0) {
    data.payloadBytes = sizes;
  }
  if (jsonSize(data) > MAX_DATA_BYTES) {
    return { truncated: true, keys: Object.keys(data).slice(0, 50) };
  }
  return data;
}

function record(type: TraceEventType, event: Loose) {
  const runId = runIdOf(event);
  if (!runId) {
    return;
  }
  import("./trace-store")
    .then(({ insertTraceEvent }) =>
      insertTraceEvent({
        runId,
        type,
        event,
        data: summarizeEvent(event),
        bytes: jsonSize(event),
      }),
    )
    .catch((error: unknown) => {
      log.error("[chat] could not record a trace event", type, error);
    });
}

export function chatTelemetry(): Telemetry {
  const telemetry: Record<string, (event: Loose) => void> = {};
  for (const type of EVENTS) {
    telemetry[type] = (event) => record(type, event);
  }
  return telemetry as Telemetry;
}
