import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openSonioxStream } from "./soniox-stream";
import type { DictationStreamError, Transcript } from "./transcript";

/** Just enough of a browser WebSocket to drive the client by hand. */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static last: FakeSocket | null = null;

  readonly url: string;
  readonly protocols: string[];
  readyState = FakeSocket.CONNECTING;
  binaryType = "blob";
  sent: (string | ArrayBuffer)[] = [];
  closedWith: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(url: string, protocols: string[]) {
    this.url = url;
    this.protocols = protocols;
    FakeSocket.last = this;
  }

  send(data: string | ArrayBuffer) {
    if (this.readyState !== FakeSocket.OPEN) {
      throw new Error("not open");
    }
    this.sent.push(data);
  }

  close(code: number) {
    this.closedWith = code;
    this.readyState = FakeSocket.CLOSED;
  }

  // Server side.
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  reply(body: unknown) {
    this.onmessage?.({ data: JSON.stringify(body) });
  }
  drop() {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }
}

function start(options: { languageHints?: string[] } = {}) {
  const transcripts: Transcript[] = [];
  const errors: DictationStreamError[] = [];
  const stream = openSonioxStream(
    {
      url: "wss://stt-rt.soniox.com/transcribe-websocket",
      apiKey: "snx_temp_abc",
      model: "stt-rt-v6",
      languageHints: options.languageHints ?? ["en", "de"],
      finishTimeoutMs: 3000,
      WebSocket: FakeSocket as unknown as typeof WebSocket,
    },
    {
      onTranscript: (transcript) => transcripts.push(transcript),
      onError: (error) => errors.push(error),
    },
  );
  const socket = FakeSocket.last;
  if (!socket) {
    throw new Error("no socket");
  }
  return { stream, socket, transcripts, errors };
}

const chunk = (bytes: number) => new ArrayBuffer(bytes);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("openSonioxStream", () => {
  it("authenticates with the subprotocol and sends the config first, without the key", () => {
    const { stream, socket } = start();
    expect(socket.protocols).toEqual(["soniox-api-key", "snx_temp_abc"]);
    stream.sendAudio(chunk(3200));
    stream.sendAudio(chunk(3200));
    expect(socket.sent).toHaveLength(0);
    socket.open();
    expect(socket.sent).toHaveLength(3);
    const config = JSON.parse(socket.sent[0] as string);
    expect(config).toEqual({
      model: "stt-rt-v6",
      audio_format: "pcm_s16le",
      sample_rate: 16_000,
      num_channels: 1,
      language_hints: ["en", "de"],
      enable_language_identification: true,
      enable_endpoint_detection: true,
      max_endpoint_delay_ms: 1500,
      endpoint_latency_adjustment_level: 2,
      endpoint_sensitivity: 0.3,
    });
    expect(JSON.stringify(config)).not.toContain("snx_temp_abc");
    expect(config).not.toHaveProperty("api_key");
    expect(socket.sent[1]).toBeInstanceOf(ArrayBuffer);
    stream.sendAudio(chunk(3200));
    expect(socket.sent).toHaveLength(4);
  });

  it("leaves language_hints out when there are none", () => {
    const { socket } = start({ languageHints: [] });
    socket.open();
    expect(JSON.parse(socket.sent[0] as string)).not.toHaveProperty(
      "language_hints",
    );
  });

  it("appends finals, replaces provisional words and hides markers", () => {
    const { socket, transcripts } = start();
    socket.open();
    socket.reply({
      tokens: [
        { text: "Hel", is_final: false },
        { text: "lo", is_final: false },
      ],
    });
    socket.reply({
      tokens: [
        { text: "Hello", is_final: true },
        { text: " wor", is_final: false },
      ],
    });
    socket.reply({
      tokens: [
        { text: " world", is_final: true },
        { text: "<end>", is_final: true },
      ],
    });
    expect(transcripts).toEqual([
      { final: "", interim: "Hello" },
      { final: "Hello", interim: " wor" },
      { final: "Hello world", interim: "" },
    ]);
  });

  it("finish sends an empty text frame and waits for finished", async () => {
    const { stream, socket, transcripts } = start();
    socket.open();
    socket.reply({ tokens: [{ text: "Last", is_final: false }] });
    let done = false;
    const finished = stream.finish().then(() => {
      done = true;
    });
    expect(socket.sent.at(-1)).toBe("");
    // No more audio once the end is asked for.
    stream.sendAudio(chunk(3200));
    expect(socket.sent.at(-1)).toBe("");
    await Promise.resolve();
    expect(done).toBe(false);
    socket.reply({ tokens: [{ text: "Last", is_final: true }] });
    socket.reply({ tokens: [{ text: " words", is_final: true }] });
    socket.reply({ tokens: [], finished: true });
    await finished;
    expect(done).toBe(true);
    expect(transcripts.at(-1)).toEqual({ final: "Last words", interim: "" });
    expect(socket.closedWith).toBe(1000);
  });

  it("finish before the socket opens sends the audio, then the end", async () => {
    const { stream, socket } = start();
    stream.sendAudio(chunk(3200));
    const finished = stream.finish();
    socket.open();
    expect(socket.sent.map((item) => typeof item)).toEqual([
      "string",
      "object",
      "string",
    ]);
    expect(socket.sent.at(-1)).toBe("");
    socket.reply({ finished: true, tokens: [] });
    await finished;
  });

  it("settles provisional words when finished never comes", async () => {
    const { stream, socket, transcripts, errors } = start();
    socket.open();
    socket.reply({
      tokens: [
        { text: "Kept", is_final: true },
        { text: " too", is_final: false },
      ],
    });
    const finished = stream.finish();
    vi.advanceTimersByTime(3000);
    await finished;
    expect(transcripts.at(-1)).toEqual({ final: "Kept too", interim: "" });
    expect(errors).toEqual([]);
    expect(socket.closedWith).toBe(1000);
  });

  it("a close while finishing resolves with what was shown", async () => {
    const { stream, socket, transcripts, errors } = start();
    socket.open();
    socket.reply({ tokens: [{ text: "Almost", is_final: false }] });
    const finished = stream.finish();
    socket.drop();
    await finished;
    expect(transcripts.at(-1)).toEqual({ final: "Almost", interim: "" });
    expect(errors).toEqual([]);
  });

  it("reports an error frame and keeps the finals", () => {
    const { socket, transcripts, errors } = start();
    socket.open();
    socket.reply({ tokens: [{ text: "Before", is_final: true }] });
    socket.reply({
      tokens: [],
      error_code: 408,
      error_type: "request_timeout",
      error_message: "Request timeout.",
    });
    expect(errors).toHaveLength(1);
    expect(errors[0]?.type).toBe("request_timeout");
    expect(errors[0]?.message).toBe("Request timeout.");
    expect(transcripts.at(-1)).toEqual({ final: "Before", interim: "" });
    // The close that follows is not a second error.
    socket.drop();
    expect(errors).toHaveLength(1);
  });

  it("an error right after opening (a bad key) is reported", () => {
    const { socket, errors } = start();
    socket.open();
    socket.reply({
      tokens: [],
      error_code: 401,
      error_type: "unauthenticated",
      error_message: "Invalid API key.",
    });
    expect(errors[0]?.type).toBe("unauthenticated");
  });

  it("reports a connection lost while listening", () => {
    const { socket, errors } = start();
    socket.open();
    socket.drop();
    expect(errors).toHaveLength(1);
    expect(errors[0]?.type).toBe("connection-lost");
  });

  it("cancel closes quietly and stops events", async () => {
    const { stream, socket, transcripts, errors } = start();
    socket.open();
    stream.cancel();
    expect(socket.closedWith).toBe(1000);
    socket.reply({ tokens: [{ text: "late", is_final: true }] });
    socket.drop();
    expect(transcripts).toEqual([]);
    expect(errors).toEqual([]);
    await stream.finish();
  });

  it("closes a socket that opens after a cancel", () => {
    const { stream, socket } = start();
    stream.cancel();
    socket.readyState = FakeSocket.CONNECTING;
    socket.open();
    expect(socket.sent).toEqual([]);
    expect(socket.closedWith).toBe(1000);
  });

  it("ignores frames that are not JSON objects", () => {
    const { socket, transcripts, errors } = start();
    socket.open();
    socket.onmessage?.({ data: "not json" });
    socket.onmessage?.({ data: new ArrayBuffer(2) });
    expect(transcripts).toEqual([]);
    expect(errors).toEqual([]);
  });
});
