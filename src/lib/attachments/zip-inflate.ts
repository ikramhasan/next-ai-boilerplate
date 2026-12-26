import "server-only";
import { pipeline, Readable } from "node:stream";
import { createInflateRaw } from "node:zlib";
import {
  type ZipDirectory,
  type ZipEntry,
  ZipError,
} from "@/lib/attachments/zip";

/*
 * Unpacks ZIP entries as streams, straight from the offsets the directory
 * reader (`zip.ts`) found. The sizes in a ZIP directory are only claims: an
 * entry can declare a kilobyte and hold gigabytes. Nothing here unpacks more
 * than an entry declared, so the caps checked on the directory hold for what
 * is actually read.
 */

// Compressed bytes fed to the inflater at a time.
const CHUNK = 64 * 1024;

function* slices(data: Uint8Array) {
  for (let offset = 0; offset < data.byteLength; offset += CHUNK) {
    yield Buffer.from(
      data.buffer,
      data.byteOffset + offset,
      Math.min(CHUNK, data.byteLength - offset),
    );
  }
}

/**
 * An entry's content, chunk by chunk. Inflation runs only as fast as the
 * caller consumes, so stopping early stops it. More output than the
 * directory declared, or than `limit`, throws `ZipError` (`invalid`); so
 * does a broken deflate stream.
 */
export async function* inflateEntry(
  archive: Uint8Array,
  entry: ZipEntry,
  limit = Number.POSITIVE_INFINITY,
): AsyncGenerator<Buffer> {
  const compressed = archive.subarray(
    entry.dataOffset,
    entry.dataOffset + entry.compressedSize,
  );
  const source = Readable.from(slices(compressed));
  const stream =
    entry.method === 0
      ? source
      : pipeline(source, createInflateRaw(), () => undefined);
  let inflated = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      inflated += chunk.byteLength;
      if (inflated > entry.uncompressedSize || inflated > limit) {
        throw new ZipError("invalid");
      }
      yield chunk;
    }
  } catch (error) {
    throw error instanceof ZipError ? error : new ZipError("invalid");
  } finally {
    stream.destroy();
  }
}

/** Bytes at an entry's start that `verifyDeclaredSizes` hands over. */
const HEAD_BYTES = 1024;

/**
 * Unpack every entry once, keeping nothing, to prove that none holds more
 * than it declares. Call it before handing an archive to a reader that
 * trusts the directory (the document converter): after it, the directory's
 * sizes are an upper bound on what that reader will unpack. Throws
 * `ZipError` (`invalid`). The work is bounded by the directory's declared
 * total, which `readZipDirectory` capped. `inspect` sees each entry's first
 * bytes, before the rest of it is unpacked, and may throw.
 */
export async function verifyDeclaredSizes(
  archive: Uint8Array,
  zip: ZipDirectory,
  inspect?: (entry: ZipEntry, head: Uint8Array) => void,
): Promise<void> {
  for (const entry of zip.entries) {
    let first = true;
    // Sizes are counted inside `inflateEntry`.
    for await (const chunk of inflateEntry(archive, entry)) {
      if (first) {
        first = false;
        inspect?.(entry, chunk.subarray(0, HEAD_BYTES));
      }
    }
  }
}
