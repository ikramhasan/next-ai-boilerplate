import { describe, expect, it, vi } from "vitest";
import { MOCK_SCRIPT, openMockStream } from "./mock-stream";
import type { DictationStreamError, Transcript } from "./transcript";

// 100 ms of 16 kHz PCM16.
const CHUNK = new ArrayBuffer(3200);

function start(options: Parameters<typeof openMockStream>[0] = {}) {
  const transcripts: Transcript[] = [];
  const errors: DictationStreamError[] = [];
  const stream = openMockStream(
    { finishDelayMs: 0, ...options },
    {
      onTranscript: (value) => transcripts.push(value),
      onError: (error) => errors.push(error),
    },
  );
  return { stream, transcripts, errors };
}

describe("openMockStream", () => {
  it("is clocked by the audio it receives", () => {
    const { stream, transcripts } = start();
    stream.sendAudio(CHUNK);
    stream.sendAudio(CHUNK);
    expect(transcripts).toEqual([]);
    stream.sendAudio(CHUNK);
    expect(transcripts).toEqual([{ final: "", interim: "Can" }]);
  });

  it("revises provisional words, then settles the whole script", () => {
    const { stream, transcripts } = start();
    for (let index = 0; index < 40; index++) {
      stream.sendAudio(CHUNK);
    }
    expect(transcripts.map((value) => value.interim)).toContain(
      "Can you graft",
    );
    const last = transcripts.at(-1);
    expect(last?.interim).toBe("");
    expect(last?.final).toBe(
      MOCK_SCRIPT.map((step) => step.final ?? "").join(""),
    );
    expect(last?.final).toContain("tradúcelo");
  });

  it("settles what is provisional on finish", async () => {
    const { stream, transcripts } = start();
    // 800 ms: "Can you draft a short" is still provisional.
    for (let index = 0; index < 8; index++) {
      stream.sendAudio(CHUNK);
    }
    await stream.finish();
    expect(transcripts.at(-1)).toEqual({
      final: "Can you draft a short",
      interim: "",
    });
  });

  it("fails like a dropped connection when asked to", () => {
    const { stream, errors } = start({ failAt: 500 });
    for (let index = 0; index < 10; index++) {
      stream.sendAudio(CHUNK);
    }
    expect(errors).toHaveLength(1);
    expect(errors[0]?.type).toBe("connection-lost");
  });

  it("goes quiet when cancelled", async () => {
    vi.useFakeTimers();
    const { stream, transcripts } = start({ finishDelayMs: 50 });
    stream.cancel();
    for (let index = 0; index < 10; index++) {
      stream.sendAudio(CHUNK);
    }
    const finished = stream.finish();
    vi.advanceTimersByTime(50);
    await finished;
    expect(transcripts).toEqual([]);
    vi.useRealTimers();
  });
});
