import type { RecordingFormat } from "@/lib/attachments/file-types";
import { recordingFormatOfName } from "@/lib/attachments/file-types";

/*
 * What an uploaded recording is, and how long, from its bytes. Pure, over a
 * reader of byte ranges: the file is in storage and may be 500 MB, so only
 * the few kilobytes that say it are ever read. Nothing is decoded.
 *
 * Every number in here comes from a stranger's file: offsets are checked
 * against the file's size, and every walk over chunks takes a bounded number
 * of steps. The length may be a lie: it only sizes the reserve and refuses
 * what is openly too long, and the charge is the length the provider
 * measured (`reserve` in `src/lib/transcription/recordings.ts`).
 */

/** Bytes from `start`, at most `length`, fewer at the file's end. */
export type RangeReader = (
  start: number,
  length: number,
) => Promise<Uint8Array>;

export interface RecordingLength {
  ms: number;
  /** The file states it; false when estimated from its bit rate. */
  declared: boolean;
}

/** How much of the start `detectRecording` and the length need. */
export const RECORDING_HEAD_BYTES = 64 * 1024;

/** Chunks (or boxes) looked at before giving up on a file. */
const MAX_CHUNKS = 256;

const latin1 = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Images that share the MP4 container. */
const STILL_BRANDS =
  /^(heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif|avis|crx |jp2 |jpx )/;

interface MpegFrame {
  kind: "mp3" | "aac";
  sampleRate: number;
  /** Samples one frame plays. */
  samples: number;
  /** MP3: bits per second. */
  bitRate: number;
  /** AAC: the frame's length in bytes. */
  length: number;
  /** MP3: bytes between the header and a VBR count. */
  sideInfo: number;
}

const MP3_RATES = [44_100, 48_000, 32_000];
/** By the header's version bits: MPEG 2.5, (reserved), 2, 1. */
const MPEG_RATE_DIVISOR = [4, 1, 2, 1];
/** Bytes, by MPEG 1 or not, then mono or not. */
const MP3_SIDE_INFO = [
  [17, 9],
  [32, 17],
];
const MP3_KBPS_1 = [
  0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320,
];
const MP3_KBPS_2 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160,
];
const AAC_RATES = [
  96_000, 88_200, 64_000, 48_000, 44_100, 32_000, 24_000, 22_050, 16_000,
  12_000, 11_025, 8000, 7350,
];

/** The MP3 (layer III) or AAC (ADTS) frame header at `at`, or null. */
function mpegFrame(bytes: Uint8Array, at: number): MpegFrame | null {
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = bytes.subarray(at, at + 6);
  if (a !== 0xff || (b & 0xe0) !== 0xe0) {
    return null;
  }
  if ((b & 0xf6) === 0xf0) {
    const sampleRate = AAC_RATES[(c >> 2) & 0xf];
    const length = ((d & 0x3) << 11) | (e << 3) | (f >> 5);
    return sampleRate && length > 7
      ? {
          kind: "aac",
          sampleRate,
          samples: 1024,
          bitRate: 0,
          length,
          sideInfo: 0,
        }
      : null;
  }
  const version = (b >> 3) & 0x3;
  const layer = (b >> 1) & 0x3;
  const rate = MP3_RATES[(c >> 2) & 0x3];
  const kbps = (version === 3 ? MP3_KBPS_1 : MP3_KBPS_2)[c >> 4];
  if (version === 1 || layer !== 1 || !rate || !kbps) {
    return null;
  }
  const mpeg1 = version === 3;
  return {
    kind: "mp3",
    sampleRate: rate / (MPEG_RATE_DIVISOR[version] ?? 1),
    samples: mpeg1 ? 1152 : 576,
    bitRate: kbps * 1000,
    length: 0,
    sideInfo: MP3_SIDE_INFO[Number(mpeg1)]?.[Number(d >> 6 === 3)] ?? 0,
  };
}

/** An MP4 family file: which of its three names it goes by. */
function detectIso(head: Uint8Array, filename: string): RecordingFormat | null {
  const box = latin1(head, 4, 4);
  if (box === "moov" || box === "mdat" || box === "wide") {
    // QuickTime from before files named their brand.
    return "mov";
  }
  if (box !== "ftyp") {
    return null;
  }
  const brand = latin1(head, 8, 4);
  if (STILL_BRANDS.test(brand)) {
    return null;
  }
  if (brand === "qt  ") {
    return "mov";
  }
  // Audio-only files often carry a general brand: the name tells which.
  return /^M4[AB] /.test(brand) || recordingFormatOfName(filename) === "m4a"
    ? "m4a"
    : "mp4";
}

/**
 * The recording format of a file from its first bytes, or null. The name
 * only tells an audio file from a video in the same MP4 container.
 */
export function detectRecording(
  head: Uint8Array,
  filename: string,
): RecordingFormat | null {
  const start = latin1(head, 0, 4);
  const kind = latin1(head, 8, 4);
  if (start === "RIFF") {
    return kind === "WAVE" ? "wav" : null;
  }
  if (start === "FORM") {
    return kind === "AIFF" || kind === "AIFC" ? "aiff" : null;
  }
  if (start === "fLaC") {
    return "flac";
  }
  if (start === "OggS") {
    return "ogg";
  }
  if (start === "#!AM") {
    return "amr";
  }
  if (start === "\x1aE\xdf\xa3") {
    // Matroska (.mkv) shares the signature and is not taken.
    return latin1(head, 0, 64).includes("webm") ? "webm" : null;
  }
  if (start.startsWith("ID3")) {
    return "mp3";
  }
  return mpegFrame(head, 0)?.kind ?? detectIso(head, filename);
}

const lengthOf = (
  units: number,
  perSecond: number,
  declared = true,
): RecordingLength | null => {
  const ms = Math.round((units / perSecond) * 1000);
  return Number.isSafeInteger(ms) && ms > 0 ? { ms, declared } : null;
};

/** Visit RIFF/AIFF chunks; `visit` returns a value to stop with it. */
async function walkChunks<T>(
  read: RangeReader,
  size: number,
  littleEndian: boolean,
  visit: (id: string, body: DataView, length: number, at: number) => T | null,
): Promise<T | null> {
  let at = 12;
  for (let step = 0; step < MAX_CHUNKS && at + 8 <= size; step++) {
    const bytes = await read(at, 48);
    if (bytes.byteLength < 8) {
      return null;
    }
    const length = viewOf(bytes).getUint32(4, littleEndian);
    const found = visit(
      latin1(bytes, 0, 4),
      viewOf(bytes.subarray(8)),
      length,
      at + 8,
    );
    if (found !== null) {
      return found;
    }
    at += 8 + length + (length % 2);
  }
  return null;
}

async function wavLength(read: RangeReader, size: number) {
  let byteRate = 0;
  return walkChunks(read, size, true, (id, body, length, at) => {
    if (id === "fmt " && body.byteLength >= 12) {
      byteRate = body.getUint32(8, true);
    }
    // A recorder that never went back to fill the size in leaves it 0 or -1.
    return id === "data" && byteRate > 0
      ? lengthOf(
          length === 0 ? size - at : Math.min(length, size - at),
          byteRate,
        )
      : null;
  });
}

async function aiffLength(read: RangeReader, size: number) {
  return walkChunks(read, size, false, (id, body) => {
    if (id !== "COMM" || body.byteLength < 18) {
      return null;
    }
    // An 80-bit float: the exponent, then the mantissa's upper half.
    const exponent = (body.getUint16(8) & 0x7fff) - 16_383 - 31;
    return lengthOf(body.getUint32(2), body.getUint32(10) * 2 ** exponent);
  });
}

function flacLength(head: Uint8Array) {
  if (head.byteLength < 26 || ((head[4] ?? 0) & 0x7f) !== 0) {
    return null;
  }
  const view = viewOf(head);
  const sampleRate = view.getUint32(18) >>> 12;
  const samples = ((head[21] ?? 0) & 0xf) * 2 ** 32 + view.getUint32(22);
  return lengthOf(samples, sampleRate);
}

/** Samples per second of an Ogg stream's position; 0 when not known. */
function oggRate(head: Uint8Array): number {
  const start = latin1(head, 0, 256);
  if (start.includes("OpusHead")) {
    return 48_000;
  }
  const vorbis = start.indexOf("\x01vorbis");
  return vorbis > 0 && head.byteLength > vorbis + 16
    ? viewOf(head).getUint32(vorbis + 12, true)
    : 0;
}

async function oggLength(read: RangeReader, size: number, head: Uint8Array) {
  const sampleRate = oggRate(head);
  const from = Math.max(0, size - RECORDING_HEAD_BYTES);
  const tail = Buffer.from(await read(from, size - from));
  // The last page's position, in samples, is the stream's length.
  const page = tail.lastIndexOf("OggS");
  return sampleRate > 0 && page >= 0 && page + 14 <= tail.byteLength
    ? lengthOf(Number(tail.readBigInt64LE(page + 6)), sampleRate)
    : null;
}

function aacLength(size: number, head: Uint8Array) {
  let at = 0;
  let frames = 0;
  let sampleRate = 0;
  for (;;) {
    const frame = mpegFrame(head, at);
    if (frame?.kind !== "aac" || at + frame.length > head.byteLength) {
      break;
    }
    at += frame.length;
    frames++;
    sampleRate = frame.sampleRate;
  }
  return frames > 0
    ? lengthOf((size / at) * frames * 1024, sampleRate, false)
    : null;
}

/** Bytes of the ID3 tag an MP3 starts with (0 without one). */
function id3Bytes(head: Uint8Array): number {
  if (latin1(head, 0, 3) !== "ID3") {
    return 0;
  }
  const [a = 0, b = 0, c = 0, d = 0] = head.subarray(6, 10);
  return 10 + ((a & 0x7f) << 21) + ((b & 0x7f) << 14) + ((c & 0x7f) << 7) + d;
}

/**
 * The number of frames an encoder of variable bit rate wrote into the first
 * one, at `at` (a Xing, Info or VBRI header); null without it.
 */
function countedFrames(
  bytes: Uint8Array,
  at: number,
  frame: MpegFrame,
): number | null {
  const view = viewOf(bytes);
  const xing = at + 4 + frame.sideInfo;
  if (
    /^(Xing|Info)$/.test(latin1(bytes, xing, 4)) &&
    xing + 12 <= bytes.byteLength &&
    view.getUint32(xing + 4) & 1
  ) {
    return view.getUint32(xing + 8);
  }
  return latin1(bytes, at + 36, 4) === "VBRI" && at + 54 <= bytes.byteLength
    ? view.getUint32(at + 50)
    : null;
}

async function mp3Length(read: RangeReader, size: number, head: Uint8Array) {
  const start = id3Bytes(head);
  if (start >= size) {
    return null;
  }
  const bytes = await read(start, 8192);
  for (let at = 0; at + 4 < bytes.byteLength; at++) {
    const frame = mpegFrame(bytes, at);
    if (frame?.kind === "mp3") {
      const frames = countedFrames(bytes, at, frame);
      return frames === null
        ? lengthOf((size - start - at) * 8, frame.bitRate, false)
        : lengthOf(frames * frame.samples, frame.sampleRate);
    }
  }
  return null;
}

/** An MP4 box's header at `at`: its name, where its content and it end. */
async function boxAt(read: RangeReader, at: number, limit: number) {
  const bytes = await read(at, 16);
  if (bytes.byteLength < 8) {
    return null;
  }
  const view = viewOf(bytes);
  // 1: the size is the 64-bit number after the name. 0: to the end.
  const short = view.getUint32(0);
  const wide = short === 1 && bytes.byteLength >= 16;
  const length = wide ? Number(view.getBigUint64(8)) : short || limit - at;
  const header = wide ? 16 : 8;
  return length < header
    ? null
    : {
        name: latin1(bytes, 4, 4),
        from: at + header,
        to: Math.min(at + length, limit),
      };
}

/** Find the MP4 box `name` between two offsets; its content's range. */
async function findBox(
  read: RangeReader,
  name: string,
  from: number,
  to: number,
): Promise<{ from: number; to: number } | null> {
  let at = from;
  for (let step = 0; step < MAX_CHUNKS && at + 8 <= to; step++) {
    const box = await boxAt(read, at, to);
    if (!box || box.name === name) {
      return box;
    }
    at = box.to;
  }
  return null;
}

async function isoLength(read: RangeReader, size: number) {
  const moov = await findBox(read, "moov", 0, size);
  const mvhd = moov && (await findBox(read, "mvhd", moov.from, moov.to));
  if (!mvhd) {
    return null;
  }
  const view = viewOf(await read(mvhd.from, 32));
  if (view.byteLength < 32) {
    return null;
  }
  // Version 1 has 64-bit times. A fragmented file says 0: not known.
  return view.getUint8(0) === 1
    ? lengthOf(Number(view.getBigUint64(24)), view.getUint32(20))
    : lengthOf(view.getUint32(16), view.getUint32(12));
}

function webmLength(head: Uint8Array) {
  const bytes = Buffer.from(head.buffer, head.byteOffset, head.byteLength);
  const info = bytes.indexOf(Buffer.from([0x15, 0x49, 0xa9, 0x66]));
  if (info < 0) {
    return null;
  }
  const end = Math.min(bytes.byteLength, info + 512);
  const part = bytes.subarray(info, end);
  const scaleAt = part.indexOf(Buffer.from([0x2a, 0xd7, 0xb1, 0x83]));
  const scale =
    scaleAt > 0 && scaleAt + 7 <= part.byteLength
      ? part.readUIntBE(scaleAt + 4, 3)
      : 1_000_000;
  for (const [marker, wide] of [
    [0x88, true],
    [0x84, false],
  ] as const) {
    const at = part.indexOf(Buffer.from([0x44, 0x89, marker]));
    if (at > 0 && at + (wide ? 11 : 7) <= part.byteLength) {
      const ticks = wide ? part.readDoubleBE(at + 3) : part.readFloatBE(at + 3);
      return lengthOf(ticks * scale, 1_000_000_000);
    }
  }
  // Browsers record without one.
  return null;
}

/**
 * How long a recording of `format` plays, or null when the file does not
 * say. `head` is its first `RECORDING_HEAD_BYTES`.
 */
export async function recordingLength(
  format: RecordingFormat,
  read: RangeReader,
  size: number,
  head: Uint8Array,
): Promise<RecordingLength | null> {
  switch (format) {
    case "wav":
      return wavLength(read, size);
    case "aiff":
      return aiffLength(read, size);
    case "flac":
      return flacLength(head);
    case "ogg":
      return oggLength(read, size, head);
    case "aac":
      return aacLength(size, head);
    case "mp3":
      return mp3Length(read, size, head);
    case "webm":
      return webmLength(head);
    case "amr":
      return null;
    default:
      return isoLength(read, size);
  }
}
