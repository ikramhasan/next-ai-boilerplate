import "server-only";
import {
  detectRecording,
  RECORDING_HEAD_BYTES,
  recordingLength,
} from "@/lib/attachments/recording";
import type { TranscriptToken } from "./transcript";
import type { TranscriptionProvider } from "./types";

/*
 * The transcription provider under `AI_MOCK=true`: a scripted transcript,
 * no network, metered like the real one. A job's whole state is in its id
 * (when it started, how long it plays, which script), so it survives a
 * restart of the server the way a real one does.
 *
 * A file whose first 64 KB hold one of these words picks a script (a WAV's
 * comment chunk is a good place): `mock:silent` (no speech), `mock:unreadable`
 * and `mock:unavailable` (fail), `mock:slow` (takes 20 seconds).
 */

const SCRIPTS = ["silent", "unreadable", "unavailable", "slow"] as const;
type Script = (typeof SCRIPTS)[number] | "talk";

const WORK_MS = 2500;
const SLOW_WORK_MS = 20_000;
/** The length of a file that does not say. */
const DEFAULT_MS = 60_000;

const SPEECH: readonly [speaker: string, text: string][] = [
  ["1", "Good morning, everyone. Let's start with the launch date."],
  ["2", "We agreed on the fourteenth of March, if the tests pass."],
  ["1", "Good. Who is writing the announcement?"],
  ["2", "I am. You'll have a draft on Friday."],
];

const JOB = /^mock-job:(\w+):(\d+):(\d+)$/;

function parseJob(jobId: string) {
  const [, script, durationMs, startedAt] = JOB.exec(jobId) ?? [];
  return script
    ? {
        script: script as Script,
        durationMs: Number(durationMs),
        startedAt: Number(startedAt),
      }
    : null;
}

export const mockProvider: TranscriptionProvider = {
  async upload({ body, size }) {
    const chunks: Uint8Array[] = [];
    let kept = 0;
    let received = 0;
    for await (const chunk of body) {
      received += chunk.byteLength;
      if (kept < RECORDING_HEAD_BYTES) {
        chunks.push(chunk);
        kept += chunk.byteLength;
      }
    }
    if (received !== size) {
      throw new Error("The mock received a file of another size.");
    }
    const head = new Uint8Array(Buffer.concat(chunks));
    const text = Buffer.from(head).toString("latin1");
    const script = SCRIPTS.find((name) => text.includes(`mock:${name}`));
    const format = detectRecording(head, "");
    // Reads the head only: a container that says its length elsewhere gets
    // the default.
    const length = format
      ? await recordingLength(
          format,
          async (start, bytes) => head.subarray(start, start + bytes),
          size,
          head,
        )
      : null;
    return `mock-file:${script ?? "talk"}:${length?.ms ?? DEFAULT_MS}`;
  },

  async start(fileId) {
    return `${fileId.replace("mock-file:", "mock-job:")}:${Date.now()}`;
  },

  async job(jobId) {
    const job = parseJob(jobId);
    if (!job) {
      return null;
    }
    const work = job.script === "slow" ? SLOW_WORK_MS : WORK_MS;
    if (Date.now() - job.startedAt < work) {
      return { status: "running", durationMs: null, unreadable: false };
    }
    const failed = job.script === "unreadable" || job.script === "unavailable";
    return {
      status: failed ? "failed" : "completed",
      durationMs: job.durationMs,
      unreadable: job.script === "unreadable",
    };
  },

  async transcript(jobId) {
    if (parseJob(jobId)?.script === "silent") {
      return [];
    }
    return SPEECH.map(
      ([speaker, text], index): TranscriptToken => ({
        text,
        speaker,
        startMs: index * 4000,
      }),
    );
  },

  async deleteJob() {
    return true;
  },

  async deleteFile() {
    // Nothing is kept.
  },

  async find() {
    return { fileIds: [], jobIds: [] };
  },
};
