import { describe, expect, it, vi } from "vitest";
import { buildZip } from "@/lib/attachments/test-zip";
import {
  readZipDirectory,
  type ZipEntry,
  ZipError,
} from "@/lib/attachments/zip";

vi.mock("server-only", () => ({}));

const { inflateEntry, verifyDeclaredSizes } = await import(
  "@/lib/attachments/zip-inflate"
);

const TEXT = "The quick brown fox jumps over the lazy dog. ".repeat(4000);

function archive() {
  const bytes = buildZip([
    { name: "packed.xml", data: TEXT },
    { name: "stored.bin", data: "stored as it is", method: 0 },
  ]);
  return { bytes, zip: readZipDirectory(bytes) };
}

function entryOf(zip: ReturnType<typeof readZipDirectory>, name: string) {
  const entry = zip.find(name);
  if (!entry) {
    throw new Error(`no entry ${name}`);
  }
  return entry;
}

async function contentOf(bytes: Uint8Array, entry: ZipEntry, limit?: number) {
  const chunks: Buffer[] = [];
  for await (const chunk of inflateEntry(bytes, entry, limit)) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

async function refusal(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    if (error instanceof ZipError) {
      return error.reason;
    }
    throw error;
  }
  return "accepted";
}

/** A copy of the archive whose directory declares `size` for `name`. */
function declaring(bytes: Uint8Array, name: string, size: number) {
  const buffer = Buffer.from(bytes);
  // The name's last occurrence is in the central directory, 46 bytes in.
  const at = buffer.lastIndexOf(Buffer.from(name)) - 46;
  buffer.writeUInt32LE(size, at + 24);
  return new Uint8Array(buffer);
}

describe("inflateEntry", () => {
  it("unpacks deflated and stored entries", async () => {
    const { bytes, zip } = archive();
    expect(await contentOf(bytes, entryOf(zip, "packed.xml"))).toBe(TEXT);
    expect(await contentOf(bytes, entryOf(zip, "stored.bin"))).toBe(
      "stored as it is",
    );
  });

  it("refuses more than the limit", async () => {
    const { bytes, zip } = archive();
    const entry = entryOf(zip, "packed.xml");
    expect(await refusal(() => contentOf(bytes, entry, 1000))).toBe("invalid");
    expect(await contentOf(bytes, entry, TEXT.length)).toBe(TEXT);
  });

  it("refuses an entry that holds more than it declares", async () => {
    const lying = declaring(archive().bytes, "packed.xml", 100);
    const zip = readZipDirectory(lying);
    expect(
      await refusal(() => contentOf(lying, entryOf(zip, "packed.xml"))),
    ).toBe("invalid");
  });

  it("refuses a broken deflate stream", async () => {
    const { bytes, zip } = archive();
    const entry = entryOf(zip, "packed.xml");
    const broken = new Uint8Array(bytes);
    broken.fill(0xff, entry.dataOffset, entry.dataOffset + 64);
    expect(await refusal(() => contentOf(broken, entry))).toBe("invalid");
  });

  it("stops unpacking when the reader stops", async () => {
    const { bytes, zip } = archive();
    let chunks = 0;
    for await (const _chunk of inflateEntry(
      bytes,
      entryOf(zip, "packed.xml"),
    )) {
      chunks++;
      break;
    }
    expect(chunks).toBe(1);
  });
});

describe("verifyDeclaredSizes", () => {
  it("accepts an honest archive", async () => {
    const { bytes, zip } = archive();
    expect(await refusal(() => verifyDeclaredSizes(bytes, zip))).toBe(
      "accepted",
    );
  });

  it("refuses an archive with an entry that holds more than it declares", async () => {
    const lying = declaring(archive().bytes, "packed.xml", 100);
    expect(
      await refusal(() => verifyDeclaredSizes(lying, readZipDirectory(lying))),
    ).toBe("invalid");
  });
});
