import { describe, expect, it } from "vitest";
import { floatToPcm16, pcmDurationMs, Resampler } from "./pcm";

function ramp(length: number, start = 0) {
  return Float32Array.from({ length }, (_, index) => start + index);
}

describe("Resampler", () => {
  it("averages each group of three samples from 48 kHz", () => {
    const resampler = new Resampler(48_000);
    expect(Array.from(resampler.push(ramp(9)))).toEqual([1, 4, 7]);
  });

  it("carries a partial group across chunks", () => {
    const resampler = new Resampler(48_000);
    const first = resampler.push(ramp(4));
    const second = resampler.push(ramp(5, 4));
    expect(Array.from(first)).toEqual([1]);
    expect(Array.from(second)).toEqual([4, 7]);
  });

  it("turns 44.1 kHz into exactly 16 kHz over time, whatever the chunks", () => {
    const resampler = new Resampler(44_100);
    let produced = 0;
    // One second in render-quantum-sized and odd-sized chunks.
    const sizes = [128, 1000, 37, 4410];
    let consumed = 0;
    let index = 0;
    while (consumed < 44_100) {
      const size = Math.min(
        sizes[index % sizes.length] ?? 128,
        44_100 - consumed,
      );
      produced += resampler.push(new Float32Array(size).fill(0.5)).length;
      consumed += size;
      index += 1;
    }
    expect(produced).toBe(16_000);
  });

  it("keeps a constant signal constant", () => {
    const resampler = new Resampler(44_100);
    const output = resampler.push(new Float32Array(4410).fill(0.25));
    expect(output.length).toBe(1600);
    expect(output.every((value) => Math.abs(value - 0.25) < 1e-6)).toBe(true);
  });

  it("passes 16 kHz through unchanged", () => {
    const resampler = new Resampler(16_000);
    expect(Array.from(resampler.push(ramp(5)))).toEqual([0, 1, 2, 3, 4]);
  });

  it("repeats samples when the context runs below 16 kHz", () => {
    const resampler = new Resampler(8000);
    expect(Array.from(resampler.push(Float32Array.from([0.5, -0.5])))).toEqual([
      0.5, 0.5, -0.5, -0.5,
    ]);
  });

  it("refuses a zero rate", () => {
    expect(() => new Resampler(0)).toThrow(RangeError);
  });
});

describe("floatToPcm16", () => {
  it("maps the full range to little-endian int16, clamping overshoot", () => {
    const view = new DataView(
      floatToPcm16(Float32Array.from([0, 1, -1, 0.5, -0.5, 2, -2])),
    );
    const values = Array.from({ length: view.byteLength / 2 }, (_, index) =>
      view.getInt16(index * 2, true),
    );
    expect(values).toEqual([0, 32767, -32768, 16384, -16384, 32767, -32768]);
  });

  it("writes little-endian bytes", () => {
    const bytes = new Uint8Array(floatToPcm16(Float32Array.from([1])));
    expect(Array.from(bytes)).toEqual([0xff, 0x7f]);
  });

  it("is empty for no samples", () => {
    expect(floatToPcm16(new Float32Array(0)).byteLength).toBe(0);
  });
});

describe("pcmDurationMs", () => {
  it("is 100 ms for 1600 samples", () => {
    expect(pcmDurationMs(3200)).toBe(100);
  });
});
