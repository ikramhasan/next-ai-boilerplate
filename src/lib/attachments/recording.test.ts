import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  detectRecording,
  type RangeReader,
  RECORDING_HEAD_BYTES,
  recordingLength,
} from "./recording";

/*
 * Real files (made with ffmpeg, a few seconds of a tone), read the way the
 * server reads them from storage: by ranges, never past the end.
 */

const DIR = path.join(process.cwd(), "test-fixtures/recordings");
const load = (name: string) =>
  new Uint8Array(readFileSync(path.join(DIR, name)));

const headOf = (file: Uint8Array) => file.subarray(0, RECORDING_HEAD_BYTES);

function reader(file: Uint8Array) {
  const reads: number[] = [];
  const read: RangeReader = async (start, length) => {
    reads.push(length);
    return file.subarray(start, start + length);
  };
  return { read, reads };
}

async function lengthOf(name: string, file = load(name)) {
  const format = detectRecording(headOf(file), name);
  return format
    ? recordingLength(format, reader(file).read, file.byteLength, headOf(file))
    : null;
}

describe("detectRecording", () => {
  it.each([
    ["cbr.mp3", "mp3"],
    ["vbr.mp3", "mp3"],
    ["memo.m4a", "m4a"],
    ["raw.aac", "aac"],
    ["clip.mp4", "mp4"],
    ["clip.mov", "mov"],
    ["fragmented.mp4", "mp4"],
    ["clip.webm", "webm"],
    ["voice.opus", "ogg"],
    ["voice.ogg", "ogg"],
    ["voice.flac", "flac"],
    ["voice.wav", "wav"],
    ["voice.aiff", "aiff"],
  ])("knows %s from its bytes", (name, format) => {
    expect(detectRecording(headOf(load(name)), name)).toBe(format);
  });

  it("does not believe the name", () => {
    expect(detectRecording(load("voice.wav"), "song.mp3")).toBe("wav");
    const text = new TextEncoder().encode("just some words, not a song");
    expect(detectRecording(text, "song.mp3")).toBeNull();
    expect(detectRecording(new Uint8Array(), "song.mp3")).toBeNull();
  });

  it("lets the name tell audio from video in an MP4 only", () => {
    const mp4 = headOf(load("clip.mp4"));
    expect(detectRecording(mp4, "memo.m4a")).toBe("m4a");
    expect(detectRecording(mp4, "memo.mp3")).toBe("mp4");
  });

  it("refuses containers that are something else", () => {
    // Matroska, a HEIC photo, a WebP image, UTF-16 text, a JPEG.
    expect(detectRecording(headOf(load("clip.mkv")), "a.webm")).toBeNull();
    const box = (brand: string) =>
      new TextEncoder().encode(`\0\0\0\x18ftyp${brand}\0\0\0\0`);
    expect(detectRecording(box("heic"), "a.mp4")).toBeNull();
    expect(detectRecording(box("avif"), "a.mp4")).toBeNull();
    const riff = new TextEncoder().encode("RIFF\x10\0\0\0WEBPVP8 ");
    expect(detectRecording(riff, "a.wav")).toBeNull();
    expect(
      detectRecording(new Uint8Array([0xff, 0xfe, 0x41, 0]), "a.mp3"),
    ).toBeNull();
    expect(
      detectRecording(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "a.mp3"),
    ).toBeNull();
  });
});

describe("recordingLength", () => {
  it.each([
    ["vbr.mp3", 3000],
    ["memo.m4a", 3000],
    ["clip.mp4", 3000],
    ["clip.mov", 3000],
    ["clip.webm", 3000],
    ["voice.opus", 3000],
    ["voice.ogg", 3000],
    ["voice.flac", 3000],
    ["voice.wav", 1000],
    ["voice.aiff", 1000],
  ])("reads the length %s states", async (name, ms) => {
    const length = await lengthOf(name);
    expect(length?.declared).toBe(true);
    expect(Math.abs((length?.ms ?? 0) - ms)).toBeLessThan(200);
  });

  it.each(["cbr.mp3", "raw.aac"])("estimates %s", async (name) => {
    const length = await lengthOf(name);
    expect(length?.declared).toBe(false);
    expect(Math.abs((length?.ms ?? 0) - 3000)).toBeLessThan(400);
  });

  it("says nothing when the file does not", async () => {
    expect(await lengthOf("fragmented.mp4")).toBeNull();
    expect(
      await recordingLength(
        "amr",
        reader(new Uint8Array(64)).read,
        64,
        new Uint8Array(64),
      ),
    ).toBeNull();
  });

  it("survives a WAV whose recorder never wrote its size", async () => {
    const file = load("voice.wav").slice();
    const data = Buffer.from(file).indexOf("data");
    file.fill(0, data + 4, data + 8);
    expect((await lengthOf("voice.wav", file))?.ms).toBe(1000);
  });

  /** `whole` cut at `at`, or filled with one byte from there on. */
  function damaged(whole: Uint8Array, at: number, fill: number | null) {
    return fill === null ? whole.slice(0, at) : whole.slice().fill(fill, at);
  }

  it.each([
    "vbr.mp3",
    "memo.m4a",
    "clip.mov",
    "clip.webm",
    "voice.ogg",
    "voice.flac",
    "voice.wav",
    "voice.aiff",
    "raw.aac",
  ])("ends on a damaged %s, in few reads", async (name) => {
    const whole = load(name);
    const format = detectRecording(headOf(whole), name) ?? "amr";
    const cuts = [5, 12, 20, 30, 45, 60, whole.byteLength >> 1];
    const files = cuts.flatMap((at) =>
      [null, 0, 0xff].map((fill) => damaged(whole, at, fill)),
    );
    for (const file of files) {
      const { read, reads } = reader(file);
      const length = await recordingLength(
        format,
        read,
        file.byteLength,
        headOf(file),
      );
      expect(length?.ms ?? 1).toBeGreaterThan(0);
      expect(reads.length).toBeLessThanOrEqual(600);
    }
  });

  it("does not walk a file of endless tiny boxes to its end", async () => {
    const boxes = new Uint8Array(8 * 10_000);
    for (let at = 0; at < boxes.length; at += 8) {
      boxes.set([0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65], at);
    }
    const { read, reads } = reader(boxes);
    expect(
      await recordingLength("mp4", read, boxes.length, headOf(boxes)),
    ).toBeNull();
    expect(reads.length).toBeLessThan(300);
  });
});
