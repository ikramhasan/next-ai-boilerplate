import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AudioUnavailableError,
  CAPTURE_START_TIMEOUT_MS,
  startAudioCapture,
} from "./audio-capture";

/** Just enough of an AudioContext for starting a capture. */
class FakeContext extends EventTarget {
  state: AudioContextState = "suspended";
  sampleRate = 48_000;
  destination = {};
  resume = vi.fn(() => new Promise<void>(() => undefined));
  audioWorklet = { addModule: vi.fn(() => Promise.resolve()) };
  createMediaStreamSource = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createGain = vi.fn(() => ({
    gain: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
}

class FakeWorkletNode {
  port: { onmessage: unknown } = { onmessage: null };
  connect = vi.fn();
  disconnect = vi.fn();
}

const stream = {} as MediaStream;

function start(context: FakeContext) {
  return startAudioCapture(
    stream,
    context as unknown as AudioContext,
    () => undefined,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("startAudioCapture", () => {
  it("fails when the context reports its audio device broken", async () => {
    const context = new FakeContext();
    const started = start(context);
    context.dispatchEvent(new Event("error"));
    await expect(started).rejects.toBeInstanceOf(AudioUnavailableError);
  });

  it("fails instead of waiting forever on a context that never resumes", async () => {
    vi.useFakeTimers();
    const context = new FakeContext();
    const started = start(context);
    const outcome = expect(started).rejects.toBeInstanceOf(
      AudioUnavailableError,
    );
    await vi.advanceTimersByTimeAsync(CAPTURE_START_TIMEOUT_MS);
    await outcome;
  });

  it("starts when the context runs", async () => {
    vi.stubGlobal("AudioWorkletNode", FakeWorkletNode);
    const context = new FakeContext();
    context.resume.mockImplementation(() => {
      context.state = "running";
      return Promise.resolve();
    });
    const capture = await start(context);
    expect(context.audioWorklet.addModule).toHaveBeenCalledOnce();
    capture.stop();
  });
});
