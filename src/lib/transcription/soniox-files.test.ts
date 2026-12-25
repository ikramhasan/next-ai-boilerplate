import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ProviderError } from "./types";

/*
 * The real client against a local server that answers in the shapes of
 * Soniox's API reference (read 2026-12-25). Soniox itself is never called.
 */

const target = vi.hoisted(() => ({ origin: "" }));
vi.mock("server-only", () => ({}));
vi.mock("@/env", () => ({
  env: { SONIOX_API_KEY: "test-key", SONIOX_REGION: "eu" },
}));
vi.mock("@/lib/dictation/soniox-hosts", () => ({
  sonioxApiOrigin: () => target.origin,
}));
const logged: unknown[] = [];
vi.mock("@/lib/log", () => ({
  localOnly: (value: unknown) => ({ localOnly: value }),
  log: {
    warn: (...args: unknown[]) => logged.push(args),
    error: (...args: unknown[]) => logged.push(args),
  },
}));

const { sonioxProvider } = await import("./soniox-files");

interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: Buffer;
}

let server: Server;
let seen: Seen[] = [];
let answer: (request: Seen) => { status: number; body?: unknown };

beforeAll(async () => {
  server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of request) {
        chunks.push(chunk as Buffer);
      }
    } catch {
      // The client gave up half-way.
      return;
    }
    const entry: Seen = {
      method: request.method ?? "",
      url: request.url ?? "",
      headers: request.headers,
      body: Buffer.concat(chunks),
    };
    seen.push(entry);
    const { status, body } = answer(entry);
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  target.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  seen = [];
  logged.length = 0;
});

const refusal = (type: string) => ({
  status_code: 400,
  error_type: type,
  message: "words of the provider",
  validation_errors: [],
  request_id: "r",
});

function streamOf(...chunks: string[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(new TextEncoder().encode(chunk));
      }
      controller.close();
    },
  });
}

const upload = (body: ReadableStream<Uint8Array>, size: number) =>
  sonioxProvider.upload({
    body,
    size,
    extension: "mp3",
    reference: "ref-1",
    signal: new AbortController().signal,
  });

describe("the Soniox client", () => {
  it("streams a file with its length and nothing about the user", async () => {
    answer = () => ({ status: 201, body: { id: "file-1", size: 11 } });
    expect(await upload(streamOf("hello ", "world"), 11)).toBe("file-1");
    const [request] = seen;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("/v1/files");
    expect(request?.headers.authorization).toBe("Bearer test-key");
    // Soniox refuses a multipart body of unknown size.
    expect(request?.headers["transfer-encoding"]).toBeUndefined();
    expect(Number(request?.headers["content-length"])).toBe(
      request?.body.byteLength,
    );
    // Read back by a multipart parser that is not ours.
    const form = await new Response(new Uint8Array(request?.body ?? []), {
      headers: { "Content-Type": request?.headers["content-type"] ?? "" },
    }).formData();
    expect([...form.keys()].sort()).toEqual(["client_reference_id", "file"]);
    expect(form.get("client_reference_id")).toBe("ref-1");
    const file = form.get("file") as File;
    expect(file.name).toBe("recording.mp3");
    expect(await file.text()).toBe("hello world");
  });

  it("starts a transcription of the file with speakers told apart", async () => {
    answer = () => ({ status: 201, body: { id: "job-1", status: "queued" } });
    expect(await sonioxProvider.start("file-1", "ref-1")).toBe("job-1");
    expect(seen[0]?.url).toBe("/v1/transcriptions");
    expect(JSON.parse(seen[0]?.body.toString() ?? "")).toEqual({
      model: "stt-async-v6",
      file_id: "file-1",
      enable_speaker_diarization: true,
      client_reference_id: "ref-1",
    });
  });

  it("reads a job's state, its length and its end", async () => {
    const job = async (body: unknown, status = 200) => {
      answer = () => ({ status, body });
      return sonioxProvider.job("job-1");
    };
    // The documented example reports 0 until processing begins.
    expect(await job({ status: "queued", audio_duration_ms: 0 })).toEqual({
      status: "running",
      durationMs: null,
      unreadable: false,
    });
    expect(
      await job({ status: "completed", audio_duration_ms: 61_000 }),
    ).toMatchObject({ status: "completed", durationMs: 61_000 });
    expect(
      await job({ status: "error", error_type: "invalid_audio_file" }),
    ).toMatchObject({ status: "failed", unreadable: true });
    expect(
      await job({ status: "error", error_type: "file_not_found" }),
    ).toMatchObject({ status: "failed", unreadable: false });
    expect(await job(refusal("transcription_not_found"), 404)).toBeNull();
  });

  it("reads the transcript's tokens", async () => {
    answer = () => ({
      status: 200,
      body: {
        id: "job-1",
        text: "Hello",
        tokens: [
          {
            text: "Hel",
            start_ms: 10,
            end_ms: 90,
            confidence: 1,
            speaker: "1",
          },
          { text: "lo", start_ms: 110, end_ms: 160, confidence: 1 },
        ],
      },
    });
    expect(await sonioxProvider.transcript("job-1")).toEqual([
      { text: "Hel", startMs: 10, speaker: "1" },
      { text: "lo", startMs: 110, speaker: null },
    ]);
  });

  it("deletes both, waits for a job in progress, and takes gone for done", async () => {
    answer = () => ({ status: 204 });
    expect(await sonioxProvider.deleteJob("job-1")).toBe(true);
    await sonioxProvider.deleteFile("file-1");
    expect(seen.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "DELETE /v1/transcriptions/job-1",
      "DELETE /v1/files/file-1",
    ]);
    answer = () => ({
      status: 409,
      body: refusal("transcription_invalid_state"),
    });
    expect(await sonioxProvider.deleteJob("job-1")).toBe(false);
    answer = () => ({ status: 404, body: refusal("file_not_found") });
    expect(await sonioxProvider.deleteJob("job-1")).toBe(true);
    await sonioxProvider.deleteFile("file-1");
  });

  it("finds what carries a reference, on every page", async () => {
    answer = ({ url }) => {
      const query = new URL(url, "http://x").searchParams;
      if (url.startsWith("/v1/transcriptions")) {
        return {
          status: 200,
          body: { transcriptions: [], next_page_cursor: null },
        };
      }
      return query.get("cursor")
        ? {
            status: 200,
            body: { files: [{ id: "b", client_reference_id: "ref-1" }] },
          }
        : {
            status: 200,
            body: {
              files: [{ id: "a", client_reference_id: "someone-else" }],
              next_page_cursor: "next",
            },
          };
    };
    expect(await sonioxProvider.find("ref-1")).toEqual({
      fileIds: ["b"],
      jobIds: [],
    });
  });

  it("tells what may pass from what will not, in our own words", async () => {
    const reasonOf = async (status: number, type: string) => {
      answer = () => ({ status, body: refusal(type) });
      const error = await sonioxProvider
        .start("file-1", "ref-1")
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(ProviderError);
      expect((error as ProviderError).message).not.toContain("words of");
      return (error as ProviderError).reason;
    };
    expect(await reasonOf(429, "limit_exceeded")).toBe("retry");
    expect(await reasonOf(500, "internal_error")).toBe("retry");
    expect(await reasonOf(402, "organization_balance_exhausted")).toBe(
      "refused",
    );
    expect(await reasonOf(401, "unauthenticated")).toBe("refused");
    expect(await reasonOf(400, "invalid_audio_file")).toBe("unreadable");
    // What the provider said is for the console only.
    expect(
      JSON.stringify(logged).replaceAll(/\{"localOnly":"(\\.|[^"])*"\}/g, ""),
    ).not.toContain("words of");
  });

  it("gives a refused, a broken and an aborted upload as such", async () => {
    answer = () => ({ status: 400, body: refusal("invalid_audio_file") });
    await expect(upload(streamOf("x"), 1)).rejects.toMatchObject({
      reason: "unreadable",
    });
    const broken = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("storage went away"));
      },
    });
    await expect(upload(broken, 5)).rejects.toMatchObject({ reason: "retry" });
    await expect(
      sonioxProvider.upload({
        body: new ReadableStream(),
        size: 5,
        extension: "mp3",
        reference: "ref-1",
        signal: AbortSignal.timeout(50),
      }),
    ).rejects.toMatchObject({ reason: "retry" });
  });
});
