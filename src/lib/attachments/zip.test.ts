import { describe, expect, it } from "vitest";
import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_UNPACKED_BYTES,
} from "@/lib/attachments/limits";
import { buildZip } from "@/lib/attachments/test-zip";
import { readZipDirectory, ZipError } from "@/lib/attachments/zip";

const CENTRAL = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
const END = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

/** A copy of `zip` with `patch` applied at the first central header. */
function patchCentral(
  zip: Uint8Array,
  patch: (buffer: Buffer, at: number) => void,
): Uint8Array {
  const buffer = Buffer.from(zip);
  patch(buffer, buffer.indexOf(CENTRAL));
  return new Uint8Array(buffer);
}

function patchEnd(
  zip: Uint8Array,
  patch: (buffer: Buffer, at: number) => void,
): Uint8Array {
  const buffer = Buffer.from(zip);
  patch(buffer, buffer.lastIndexOf(END));
  return new Uint8Array(buffer);
}

function refusal(bytes: Uint8Array): string {
  try {
    readZipDirectory(bytes);
  } catch (error) {
    if (error instanceof ZipError) {
      return error.reason;
    }
    throw error;
  }
  return "accepted";
}

const sample = () =>
  buildZip([
    { name: "a.txt", data: "hello hello hello" },
    { name: "dir/b.bin", data: new Uint8Array([1, 2, 3]), method: 0 },
  ]);

describe("readZipDirectory", () => {
  it("lists entries with sizes, methods and data offsets", () => {
    const zip = sample();
    const directory = readZipDirectory(zip);
    expect(directory.entries.map((entry) => entry.name)).toEqual([
      "a.txt",
      "dir/b.bin",
    ]);
    const stored = directory.find("DIR/B.BIN");
    expect(stored).toMatchObject({
      method: 0,
      compressedSize: 3,
      uncompressedSize: 3,
    });
    const offset = stored?.dataOffset ?? 0;
    expect([...zip.subarray(offset, offset + 3)]).toEqual([1, 2, 3]);
    expect(directory.find("a.txt")).toMatchObject({
      method: 8,
      uncompressedSize: 17,
    });
    expect(directory.find("missing")).toBeNull();
  });

  it("accepts an archive with a trailing comment", () => {
    const zip = Buffer.from(sample());
    const comment = Buffer.from("made by a test");
    zip.writeUInt16LE(comment.byteLength, zip.byteLength - 2);
    expect(refusal(new Uint8Array(Buffer.concat([zip, comment])))).toBe(
      "accepted",
    );
  });

  it("refuses what is not a ZIP, or a truncated one", () => {
    expect(refusal(new Uint8Array(100))).toBe("invalid");
    const zip = sample();
    expect(refusal(zip.subarray(0, zip.byteLength - 5))).toBe("invalid");
    // Junk after the end record: the comment length no longer matches.
    expect(refusal(new Uint8Array([...zip, 0, 0, 0]))).toBe("invalid");
  });

  it("refuses encrypted entries", () => {
    const zip = patchCentral(sample(), (buffer, at) => {
      buffer.writeUInt16LE(buffer.readUInt16LE(at + 8) | 1, at + 8);
    });
    expect(refusal(zip)).toBe("encrypted");
  });

  it("refuses ZIP64", () => {
    const sizes = patchCentral(sample(), (buffer, at) => {
      buffer.writeUInt32LE(0xffffffff, at + 24);
    });
    expect(refusal(sizes)).toBe("zip64");
    const count = patchEnd(sample(), (buffer, at) => {
      buffer.writeUInt16LE(0xffff, at + 8);
      buffer.writeUInt16LE(0xffff, at + 10);
    });
    expect(refusal(count)).toBe("zip64");
  });

  it("refuses multi-disk archives", () => {
    const zip = patchEnd(sample(), (buffer, at) => {
      buffer.writeUInt16LE(1, at + 4);
    });
    expect(refusal(zip)).toBe("multi_disk");
  });

  it("refuses too many entries before reading them", () => {
    const zip = patchEnd(sample(), (buffer, at) => {
      buffer.writeUInt16LE(MAX_ARCHIVE_ENTRIES + 1, at + 8);
      buffer.writeUInt16LE(MAX_ARCHIVE_ENTRIES + 1, at + 10);
    });
    expect(refusal(zip)).toBe("too_many_entries");
  });

  it("refuses a declared unpacked size beyond the cap (a zip bomb)", () => {
    const zip = patchCentral(sample(), (buffer, at) => {
      buffer.writeUInt32LE(MAX_ARCHIVE_UNPACKED_BYTES + 1, at + 24);
    });
    expect(refusal(zip)).toBe("too_large");
  });

  it("refuses unknown methods, lying stored sizes and duplicate names", () => {
    const method = patchCentral(sample(), (buffer, at) => {
      buffer.writeUInt16LE(12, at + 10); // bzip2
    });
    expect(refusal(method)).toBe("invalid");
    const stored = buildZip([{ name: "x", data: "abc", method: 0 }]);
    expect(
      refusal(
        patchCentral(stored, (buffer, at) => buffer.writeUInt32LE(9, at + 24)),
      ),
    ).toBe("invalid");
    expect(
      refusal(
        buildZip([
          { name: "word/document.xml", data: "a" },
          { name: "WORD/document.xml", data: "b" },
        ]),
      ),
    ).toBe("invalid");
  });

  it("refuses offsets that point outside the archive", () => {
    const zip = patchCentral(sample(), (buffer, at) => {
      buffer.writeUInt32LE(0x7fffffff, at + 42);
    });
    expect(refusal(zip)).toBe("invalid");
    const directory = patchEnd(sample(), (buffer, at) => {
      buffer.writeUInt32LE(buffer.byteLength, at + 16);
    });
    expect(refusal(directory)).toBe("invalid");
  });
});
