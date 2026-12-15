// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechInputStreamSession } from "@/components/ui/speech-input";
import type { DictationClient } from "@/lib/dictation/client";
import type {
  Transcript,
  TranscriptStreamEvents,
} from "@/lib/dictation/transcript";
import { useDictation } from "./use-dictation";

/*
 * The hook's microphone handling, without a microphone or a provider: the
 * "not hearing anything" suggestion at the start of a session, and a
 * switch of microphone mid-session.
 */

const captures: { stream: MediaStream; stop: ReturnType<typeof vi.fn> }[] = [];

vi.mock("@/lib/dictation/audio-capture", () => ({
  startAudioCapture: (stream: MediaStream) => {
    const capture = { stream, stop: vi.fn() };
    captures.push(capture);
    return Promise.resolve({ stop: capture.stop });
  },
}));

class FakeAudioContext {
  close() {
    return Promise.resolve();
  }
}

function fakeStream(name: string) {
  return { id: name } as unknown as MediaStream;
}

function setup() {
  let events: TranscriptStreamEvents | null = null;
  const client: DictationClient = {
    open: () => Promise.resolve({ id: "s1", mode: "mock", maxSeconds: 600 }),
    close: () => Promise.resolve(),
    connect: (_session, streamEvents) => {
      events = streamEvents;
      return {
        sendAudio: () => undefined,
        finish: () => Promise.resolve(),
        cancel: () => undefined,
      };
    },
  };
  const getStream = vi.fn((deviceId: string | null) =>
    Promise.resolve(fakeStream(deviceId ?? "default")),
  );
  const field = document.createElement("div");
  field.append(document.createElement("textarea"));
  const hook = renderHook(
    ({ deviceId }: { deviceId: string | null }) =>
      useDictation({
        value: "",
        onValueChange: () => undefined,
        onSubmit: () => undefined,
        fieldRef: { current: field },
        client,
        deviceId,
        getStream,
      }),
    { initialProps: { deviceId: "pods" as string | null } },
  );
  const replaceStream = vi.fn(() => true);

  async function start() {
    const stream = await act(() =>
      hook.result.current.speechInputProps.getStream(),
    );
    const controls: SpeechInputStreamSession = {
      stream,
      signal: new AbortController().signal,
      finish: () => undefined,
      noSpeech: () => undefined,
      fail: () => undefined,
      replaceStream,
    };
    await act(() => hook.result.current.speechInputProps.onStream(controls));
  }

  function say(transcript: Transcript) {
    act(() => events?.onTranscript(transcript));
  }

  return { hook, getStream, replaceStream, start, say };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeAudioContext);
  captures.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDictation: not hearing anything", () => {
  it("suggests another microphone 3 s after the stream opens, then hides", async () => {
    const { hook, start } = setup();
    await start();
    act(() => vi.advanceTimersByTime(2900));
    expect(hook.result.current.nudge).toBe(false);
    act(() => vi.advanceTimersByTime(200));
    expect(hook.result.current.nudge).toBe(true);
    act(() => vi.advanceTimersByTime(6000));
    expect(hook.result.current.nudge).toBe(false);
  });

  it("stays quiet when words arrive in time", async () => {
    const { hook, start, say } = setup();
    await start();
    act(() => vi.advanceTimersByTime(1000));
    say({ final: "", interim: "Hello" });
    act(() => vi.advanceTimersByTime(5000));
    expect(hook.result.current.nudge).toBe(false);
  });

  it("checks only at the start, never on a pause later", async () => {
    const { hook, start, say } = setup();
    await start();
    say({ final: "Hello there.", interim: "" });
    act(() => vi.advanceTimersByTime(8000));
    expect(hook.result.current.nudge).toBe(false);
  });

  it("hides once words arrive, or when dismissed", async () => {
    const { hook, start, say } = setup();
    await start();
    act(() => vi.advanceTimersByTime(3000));
    expect(hook.result.current.nudge).toBe(true);
    say({ final: "", interim: "Hi" });
    expect(hook.result.current.nudge).toBe(false);

    const second = setup();
    await second.start();
    act(() => vi.advanceTimersByTime(3000));
    act(() => second.hook.result.current.dismissNudge());
    expect(second.hook.result.current.nudge).toBe(false);
  });
});

describe("useDictation: microphones", () => {
  it("opens the chosen microphone", async () => {
    const { getStream, start } = setup();
    await start();
    expect(getStream).toHaveBeenCalledWith("pods");
  });

  it("switches mid-session without a new session", async () => {
    const { hook, getStream, replaceStream, start } = setup();
    await start();
    const first = captures[0];
    await act(async () => {
      hook.result.current.switchMicrophone("shure");
      await vi.runOnlyPendingTimersAsync();
    });
    expect(getStream).toHaveBeenLastCalledWith("shure");
    const next = captures[1];
    expect(replaceStream).toHaveBeenCalledWith(next?.stream);
    expect(first?.stop).toHaveBeenCalled();
    expect(next?.stop).not.toHaveBeenCalled();
  });

  it("keeps the current microphone when the session is finishing", async () => {
    const { hook, replaceStream, start } = setup();
    replaceStream.mockReturnValue(false);
    await start();
    const first = captures[0];
    await act(async () => {
      hook.result.current.switchMicrophone("shure");
      await vi.runOnlyPendingTimersAsync();
    });
    expect(first?.stop).not.toHaveBeenCalled();
    expect(captures[1]?.stop).toHaveBeenCalled();
  });
});
