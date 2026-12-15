// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  microphoneChoiceStore,
  parseMicrophoneChoice,
  resolveMicrophone,
} from "./microphone";

const INPUTS = [
  { deviceId: "default", label: "Default - MacBook Pro Microphone" },
  { deviceId: "mac", label: "MacBook Pro Microphone" },
  { deviceId: "pods", label: "AirPods Pro" },
];

describe("parseMicrophoneChoice", () => {
  it("reads a stored choice", () => {
    expect(
      parseMicrophoneChoice('{"deviceId":"pods","label":"AirPods Pro"}'),
    ).toEqual({ deviceId: "pods", label: "AirPods Pro" });
  });

  it("treats anything else as no choice", () => {
    for (const raw of [
      null,
      "",
      "pods",
      "null",
      "[]",
      '{"deviceId":1,"label":"x"}',
      '{"deviceId":"pods"}',
      '{"deviceId":"default","label":"Default"}',
      '{"deviceId":"","label":""}',
    ]) {
      expect(parseMicrophoneChoice(raw)).toBeNull();
    }
  });
});

describe("resolveMicrophone", () => {
  it("follows the system default without a choice", () => {
    expect(resolveMicrophone(null, INPUTS)).toBeNull();
  });

  it("opens the chosen device when it is present", () => {
    expect(
      resolveMicrophone({ deviceId: "pods", label: "AirPods Pro" }, INPUTS),
    ).toBe("pods");
  });

  it("finds the device by its name when its id changed", () => {
    expect(
      resolveMicrophone({ deviceId: "old-id", label: "AirPods Pro" }, INPUTS),
    ).toBe("pods");
  });

  it("uses the default while the chosen device is not connected", () => {
    expect(
      resolveMicrophone({ deviceId: "shure", label: "Shure MV7+" }, INPUTS),
    ).toBeNull();
  });

  it("never matches an unnamed device or the default alias by name", () => {
    expect(
      resolveMicrophone({ deviceId: "gone", label: "" }, [
        { deviceId: "x", label: "" },
      ]),
    ).toBeNull();
    expect(
      resolveMicrophone(
        { deviceId: "gone", label: "Default - MacBook Pro Microphone" },
        INPUTS,
      ),
    ).toBeNull();
  });
});

describe("microphoneChoiceStore", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("saves, reads back the same object, and clears", () => {
    const listener = vi.fn();
    const unsubscribe = microphoneChoiceStore.subscribe(listener);
    microphoneChoiceStore.set({ deviceId: "pods", label: "AirPods Pro" });
    const first = microphoneChoiceStore.get();
    expect(first).toEqual({ deviceId: "pods", label: "AirPods Pro" });
    expect(microphoneChoiceStore.get()).toBe(first);
    microphoneChoiceStore.set(null);
    expect(microphoneChoiceStore.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it("follows a change made in another tab", () => {
    const listener = vi.fn();
    const unsubscribe = microphoneChoiceStore.subscribe(listener);
    window.localStorage.setItem(
      "dictation:microphone",
      '{"deviceId":"mac","label":"MacBook Pro Microphone"}',
    );
    window.dispatchEvent(
      new StorageEvent("storage", { key: "dictation:microphone" }),
    );
    expect(listener).toHaveBeenCalledOnce();
    expect(microphoneChoiceStore.get()?.deviceId).toBe("mac");
    unsubscribe();
  });
});
