import { describe, expect, it } from "vitest";
import { getAudioPeaks, reducePeaks, resamplePeaks } from "./audio-peaks";

describe("reducePeaks", () => {
  it("takes the loudest sample of each slice, scaled so the loudest is 1", () => {
    const samples = [0.1, -0.2, 0.05, 0.4, -0.8, 0.2, 0, 0.1];
    expect(reducePeaks([samples], 4)).toEqual([0.25, 0.5, 1, 0.13]);
  });

  it("combines channels by their loudest sample", () => {
    expect(
      reducePeaks(
        [
          [0.5, 0, 0, 0],
          [0, 0, 0, -1],
        ],
        2,
      ),
    ).toEqual([0.5, 1]);
  });

  it("returns zeros for silence and nothing for no audio", () => {
    expect(reducePeaks([[0, 0, 0, 0]], 2)).toEqual([0, 0]);
    expect(reducePeaks([], 4)).toEqual([]);
    expect(reducePeaks([[0.5]], 0)).toEqual([]);
  });

  it("repeats samples when asked for more peaks than samples", () => {
    expect(reducePeaks([[0.5, 1]], 4)).toEqual([0.5, 0.5, 1, 1]);
  });
});

describe("resamplePeaks", () => {
  it("keeps the loudest peak of each slice when shrinking", () => {
    expect(resamplePeaks([0.1, 0.9, 0.3, 0.2, 0.5, 0.4], 3)).toEqual([
      0.9, 0.3, 0.5,
    ]);
  });

  it("interpolates when stretching", () => {
    expect(resamplePeaks([0, 1], 5)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it("clamps to 0..1 and pads empty input with zeros", () => {
    expect(resamplePeaks([-1, 2], 2)).toEqual([0, 1]);
    expect(resamplePeaks([], 3)).toEqual([0, 0, 0]);
  });
});

describe("getAudioPeaks", () => {
  it("resolves [] without Web Audio", async () => {
    await expect(getAudioPeaks(new ArrayBuffer(8), 32)).resolves.toEqual([]);
  });
});
