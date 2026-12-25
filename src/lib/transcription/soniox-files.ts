import "server-only";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { z } from "zod";
import { env } from "@/env";
import { TRANSCRIPTION_MODEL } from "@/lib/ai/limits";
import { sonioxApiOrigin } from "@/lib/dictation/soniox-hosts";
import { localOnly, log } from "@/lib/log";
import {
  ProviderError,
  type ProviderJob,
  type TranscriptionProvider,
} from "./types";

/*
 * Soniox's file transcription over its REST API
 * (https://docs.soniox.com/stt/async/async-transcription): upload the file,
 * create a transcription of it, ask until it is done, read the tokens,
 * delete both. It finds out the format and the language by itself and takes
 * the audio out of a video. Nothing about the user or the app is sent: the
 * file is called `recording.<extension>` and the reference is our row's id.
 */

const TIMEOUT_MS = 30_000;
/** The transcript of hours of speech is tens of megabytes of tokens. */
const TRANSCRIPT_TIMEOUT_MS = 120_000;
/** An upload that moves nothing for this long is given up. */
const UPLOAD_IDLE_MS = 60_000;
/** …and one that is sent waits this long for its answer. */
const UPLOAD_ANSWER_MS = 5 * 60_000;
/** Pages of a list read at most (1,000 entries each; it holds 2,000). */
const MAX_PAGES = 10;

const idSchema = z.object({ id: z.string().min(1) });
const errorSchema = z.object({ error_type: z.string() });
const jobSchema = z.object({
  status: z.string(),
  audio_duration_ms: z.number().nullish(),
  error_type: z.string().nullish(),
});
const transcriptSchema = z.object({
  tokens: z.array(
    z.object({
      text: z.string(),
      start_ms: z.number().nullish(),
      speaker: z.union([z.string(), z.number()]).nullish(),
    }),
  ),
});
const entrySchema = z.object({
  id: z.string(),
  client_reference_id: z.string().nullish(),
});
const listSchema = z.object({
  files: z.array(entrySchema).optional(),
  transcriptions: z.array(entrySchema).optional(),
  next_page_cursor: z.string().nullish(),
});

/** The states a job ends in; every other one is still running. */
const JOB_STATUS: Partial<Record<string, ProviderJob["status"]>> = {
  completed: "completed",
  error: "failed",
  failed: "failed",
};

/** Failures that are about the file, by Soniox's `error_type`. */
const UNREADABLE = new Set(["invalid_audio_file"]);

function apiKey(): string {
  const key = env.SONIOX_API_KEY;
  if (!key) {
    throw new ProviderError("There is no Soniox key.", "refused");
  }
  return key;
}

const urlOf = (path: string) =>
  `${sonioxApiOrigin(env.SONIOX_REGION)}/v1${path}`;

/** A refusal as our error; what Soniox said stays in the console. */
function refusal(what: string, status: number, body: string): ProviderError {
  log.warn(
    `[transcription] Soniox answered ${status} to ${what}`,
    localOnly(body.slice(0, 500)),
  );
  let type = "";
  try {
    type = errorSchema.parse(JSON.parse(body)).error_type;
  } catch {
    // Not its error shape: the status decides.
  }
  const passing = status === 429 || status === 408 || status >= 500;
  return new ProviderError(
    `Soniox answered ${status} to ${what}.`,
    UNREADABLE.has(type) ? "unreadable" : (passing && "retry") || "refused",
  );
}

function unreachable(what: string, error: unknown): ProviderError {
  log.warn(
    `[transcription] Soniox could not be reached for ${what}`,
    localOnly(error instanceof Error ? error.message : String(error)),
  );
  return new ProviderError(`Soniox could not be reached for ${what}.`, "retry");
}

/** A small JSON request; `accept` lists statuses returned without a body. */
async function call(
  what: string,
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
  accept: readonly number[] = [],
): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey()}`,
  };
  if (init.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  let status: number;
  let text: string;
  try {
    const response = await fetch(urlOf(path), {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
      cache: "no-store",
    });
    status = response.status;
    text = await response.text();
  } catch (error) {
    throw unreachable(what, error);
  }
  if (accept.includes(status) || status === 204) {
    return { status, body: null };
  }
  if (status < 200 || status > 299) {
    throw refusal(what, status, text);
  }
  try {
    return { status, body: JSON.parse(text) };
  } catch {
    throw new ProviderError(`Soniox's answer to ${what} is not JSON.`, "retry");
  }
}

function parsed<T>(what: string, schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ProviderError(
      `Soniox's answer to ${what} has an unknown shape.`,
      "retry",
    );
  }
  return result.data;
}

/** The ids of a list's entries that carry `reference`. */
async function idsOf(
  list: "files" | "transcriptions",
  reference: string,
): Promise<string[]> {
  const found: string[] = [];
  let cursor: string | null | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: "1000" });
    if (cursor) {
      query.set("cursor", cursor);
    }
    const what = `list ${list}`;
    const { body } = await call(what, `/${list}?${query}`);
    const answer = parsed(what, listSchema, body);
    for (const entry of answer[list] ?? []) {
      if (entry.client_reference_id === reference) {
        found.push(entry.id);
      }
    }
    cursor = answer.next_page_cursor;
    if (!cursor) {
      break;
    }
  }
  return found;
}

/**
 * `POST /v1/files`, streamed. With `node:http`, not `fetch`: Soniox refuses
 * a multipart body of unknown size, and `fetch` cannot state the length of
 * a stream.
 */
async function uploadFile({
  body,
  size,
  extension,
  reference,
  signal,
}: Parameters<TranscriptionProvider["upload"]>[0]): Promise<string> {
  const what = "a file";
  const url = new URL(urlOf("/files"));
  const boundary = `----recording-${crypto.randomUUID()}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="client_reference_id"\r\n\r\n${reference}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="recording.${extension}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  const source = Readable.fromWeb(body as NodeWebReadableStream<Uint8Array>);
  const send = url.protocol === "http:" ? httpRequest : httpsRequest;
  const request = send(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
      "Content-Length": head.byteLength + size + tail.byteLength,
    },
    signal,
    timeout: UPLOAD_IDLE_MS,
  });
  request.on("timeout", () => request.destroy(new Error("The upload stalled")));

  const answered = new Promise<{ status: number; text: string }>(
    (resolve, reject) => {
      request.on("error", reject);
      request.on("response", (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += text.length < 100_000 ? chunk : "";
        });
        response.on("end", () =>
          resolve({ status: response.statusCode ?? 0, text }),
        );
        response.on("error", reject);
      });
    },
  );
  const sent = pipeline(async function* () {
    yield head;
    yield* source;
    yield tail;
    request.setTimeout(UPLOAD_ANSWER_MS);
  }, request);
  let answer: { status: number; text: string };
  try {
    // Soniox may answer (and close) before it has the whole file: the
    // answer counts, not the broken pipe.
    [answer] = await Promise.all([
      answered,
      sent.catch(async (error: unknown) => {
        const early = await Promise.race([
          answered,
          new Promise<null>((resolve) => setTimeout(resolve, 1000, null)),
        ]);
        if (!early) {
          throw error;
        }
      }),
    ]);
  } catch (error) {
    throw unreachable(what, error);
  } finally {
    source.destroy();
    request.destroy();
  }
  if (answer.status < 200 || answer.status > 299) {
    throw refusal(what, answer.status, answer.text);
  }
  let json: unknown = null;
  try {
    json = JSON.parse(answer.text);
  } catch {
    // Refused by the schema below.
  }
  return parsed(what, idSchema, json).id;
}

const pathOf = (list: "files" | "transcriptions", id: string) =>
  `/${list}/${encodeURIComponent(id)}`;

export const sonioxProvider: TranscriptionProvider = {
  upload: uploadFile,

  async start(fileId, reference) {
    const what = "a transcription";
    const { body } = await call(what, "/transcriptions", {
      method: "POST",
      body: {
        model: TRANSCRIPTION_MODEL,
        file_id: fileId,
        enable_speaker_diarization: true,
        client_reference_id: reference,
      },
    });
    return parsed(what, idSchema, body).id;
  },

  async job(jobId) {
    const what = "a transcription's state";
    const { status, body } = await call(
      what,
      pathOf("transcriptions", jobId),
      {},
      [404],
    );
    if (status === 404) {
      return null;
    }
    const job = parsed(what, jobSchema, body);
    const outcome = JOB_STATUS[job.status] ?? "running";
    if (outcome === "failed") {
      log.warn(
        "[transcription] Soniox could not transcribe a file",
        localOnly(job.error_type ?? "no reason"),
      );
    }
    return {
      status: outcome,
      durationMs: job.audio_duration_ms || null,
      unreadable: UNREADABLE.has(job.error_type ?? ""),
    };
  },

  async transcript(jobId) {
    const what = "a transcript";
    const { body } = await call(
      what,
      `${pathOf("transcriptions", jobId)}/transcript`,
      { timeoutMs: TRANSCRIPT_TIMEOUT_MS },
    );
    return parsed(what, transcriptSchema, body).tokens.map((token) => ({
      text: token.text,
      startMs: token.start_ms ?? 0,
      speaker: token.speaker == null ? null : String(token.speaker),
    }));
  },

  async deleteJob(jobId) {
    const { status } = await call(
      "deleting a transcription",
      pathOf("transcriptions", jobId),
      { method: "DELETE" },
      [404, 409],
    );
    return status !== 409;
  },

  async deleteFile(fileId) {
    await call(
      "deleting a file",
      pathOf("files", fileId),
      { method: "DELETE" },
      [404],
    );
  },

  async find(reference) {
    const [fileIds, jobIds] = await Promise.all([
      idsOf("files", reference),
      idsOf("transcriptions", reference),
    ]);
    return { fileIds, jobIds };
  },
};
