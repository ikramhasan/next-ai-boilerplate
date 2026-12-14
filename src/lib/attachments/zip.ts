import {
  MAX_ARCHIVE_ENTRIES,
  MAX_ARCHIVE_UNPACKED_BYTES,
} from "@/lib/attachments/limits";

/*
 * A ZIP central directory reader, for telling Office files apart and for
 * finding the parts the spreadsheet reader inflates. Pure: it reads the
 * directory and the local headers only, never unpacks anything, and has no
 * dependency.
 *
 * It refuses, before anything is inflated, every archive a document upload
 * has no reason to be: too many entries, a declared unpacked size beyond the
 * cap (a "zip bomb" announces itself here, or lies and is caught when the
 * reader inflates more than was declared), ZIP64, multi-disk archives,
 * encrypted entries, compression other than stored or deflate, duplicate
 * names, and any offset or size that points outside the file.
 */

export type ZipEntry = {
  /** The name as stored (UTF-8, or Latin-1 for old writers). */
  name: string;
  /** 0 stored, 8 deflate. */
  method: 0 | 8;
  compressedSize: number;
  uncompressedSize: number;
  /** Where the entry's compressed bytes start in the archive. */
  dataOffset: number;
};

export type ZipDirectory = {
  entries: readonly ZipEntry[];
  /** Look up an entry by name, ignoring ASCII case (OPC part names do). */
  find(name: string): ZipEntry | null;
};

export type ZipRefusal =
  | "invalid"
  | "too_many_entries"
  | "too_large"
  | "zip64"
  | "multi_disk"
  | "encrypted";

export class ZipError extends Error {
  readonly reason: ZipRefusal;
  constructor(reason: ZipRefusal) {
    super(`ZIP refused: ${reason}`);
    this.name = "ZipError";
    this.reason = reason;
  }
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const END_OF_DIRECTORY_SIZE = 22;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const MAX_COMMENT = 0xffff;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_STRONG_ENCRYPTION = 0x0040;
const FLAG_UTF8 = 0x0800;

const utf8 = new TextDecoder("utf-8", { fatal: true });
const latin1 = new TextDecoder("latin1");

/** True when the bytes start with a ZIP local file header. */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 && view(bytes).getUint32(0, true) === LOCAL_HEADER
  );
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

/** The offset of the end-of-central-directory record, searched backwards. */
function findEndOfDirectory(bytes: Uint8Array, data: DataView): number {
  const lowest = Math.max(
    0,
    bytes.byteLength - END_OF_DIRECTORY_SIZE - MAX_COMMENT,
  );
  for (
    let offset = bytes.byteLength - END_OF_DIRECTORY_SIZE;
    offset >= lowest;
    offset--
  ) {
    if (
      data.getUint32(offset, true) === END_OF_DIRECTORY &&
      // The comment must run exactly to the end of the file; otherwise the
      // signature is just bytes inside an entry or a comment.
      offset + END_OF_DIRECTORY_SIZE + data.getUint16(offset + 20, true) ===
        bytes.byteLength
    ) {
      return offset;
    }
  }
  throw new ZipError("invalid");
}

function decodeName(raw: Uint8Array, flags: number): string {
  if (flags & FLAG_UTF8) {
    try {
      return utf8.decode(raw);
    } catch {
      throw new ZipError("invalid");
    }
  }
  return latin1.decode(raw);
}

type Directory = { offset: number; size: number; count: number; end: number };

/** Locate the central directory from the end record, refusing what we skip. */
function readEndRecord(bytes: Uint8Array, data: DataView): Directory {
  const end = findEndOfDirectory(bytes, data);
  if (end >= 20 && data.getUint32(end - 20, true) === ZIP64_LOCATOR) {
    throw new ZipError("zip64");
  }
  const disk = data.getUint16(end + 4, true);
  const directoryDisk = data.getUint16(end + 6, true);
  const entriesOnDisk = data.getUint16(end + 8, true);
  const count = data.getUint16(end + 10, true);
  const size = data.getUint32(end + 12, true);
  const offset = data.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) {
    throw new ZipError("zip64");
  }
  if (disk !== 0 || directoryDisk !== 0 || entriesOnDisk !== count) {
    throw new ZipError("multi_disk");
  }
  if (count > MAX_ARCHIVE_ENTRIES) {
    throw new ZipError("too_many_entries");
  }
  if (count === 0 || offset + size > end) {
    throw new ZipError("invalid");
  }
  return { offset, size, count, end };
}

/** The fixed fields of a central directory header at `offset`. */
function readCentralHeader(data: DataView, offset: number) {
  return {
    flags: data.getUint16(offset + 8, true),
    method: data.getUint16(offset + 10, true),
    compressedSize: data.getUint32(offset + 20, true),
    uncompressedSize: data.getUint32(offset + 24, true),
    nameLength: data.getUint16(offset + 28, true),
    extraLength: data.getUint16(offset + 30, true),
    commentLength: data.getUint16(offset + 32, true),
    disk: data.getUint16(offset + 34, true),
    localOffset: data.getUint32(offset + 42, true),
  };
}

function checkCentralHeader(header: ReturnType<typeof readCentralHeader>) {
  if (header.flags & (FLAG_ENCRYPTED | FLAG_STRONG_ENCRYPTION)) {
    throw new ZipError("encrypted");
  }
  if (
    header.compressedSize === 0xffffffff ||
    header.uncompressedSize === 0xffffffff ||
    header.localOffset === 0xffffffff
  ) {
    throw new ZipError("zip64");
  }
  if (header.disk !== 0) {
    throw new ZipError("multi_disk");
  }
  const stored = header.method === 0;
  if (
    !(stored || header.method === 8) ||
    (stored && header.compressedSize !== header.uncompressedSize)
  ) {
    throw new ZipError("invalid");
  }
}

/**
 * Where an entry's data starts: after its local header, which repeats the
 * name, and its extra field (whose length may differ from the central one).
 */
function dataOffsetOf(
  data: DataView,
  localOffset: number,
  compressedSize: number,
  directory: Directory,
): number {
  if (
    localOffset + LOCAL_HEADER_SIZE > directory.offset ||
    data.getUint32(localOffset, true) !== LOCAL_HEADER
  ) {
    throw new ZipError("invalid");
  }
  const dataOffset =
    localOffset +
    LOCAL_HEADER_SIZE +
    data.getUint16(localOffset + 26, true) +
    data.getUint16(localOffset + 28, true);
  if (dataOffset + compressedSize > directory.offset) {
    throw new ZipError("invalid");
  }
  return dataOffset;
}

/** One central directory entry at `offset`, and where the next one starts. */
function readEntry(
  bytes: Uint8Array,
  data: DataView,
  offset: number,
  directory: Directory,
): { entry: ZipEntry; next: number } {
  if (
    offset + CENTRAL_HEADER_SIZE > directory.end ||
    data.getUint32(offset, true) !== CENTRAL_HEADER
  ) {
    throw new ZipError("invalid");
  }
  const header = readCentralHeader(data, offset);
  const nameStart = offset + CENTRAL_HEADER_SIZE;
  const next =
    nameStart + header.nameLength + header.extraLength + header.commentLength;
  if (next > directory.end) {
    throw new ZipError("invalid");
  }
  checkCentralHeader(header);
  const entry: ZipEntry = {
    name: decodeName(
      bytes.subarray(nameStart, nameStart + header.nameLength),
      header.flags,
    ),
    method: header.method === 0 ? 0 : 8,
    compressedSize: header.compressedSize,
    uncompressedSize: header.uncompressedSize,
    dataOffset: dataOffsetOf(
      data,
      header.localOffset,
      header.compressedSize,
      directory,
    ),
  };
  return { entry, next };
}

/**
 * Read and check the central directory. Throws `ZipError` with the reason
 * the archive is refused.
 */
export function readZipDirectory(bytes: Uint8Array): ZipDirectory {
  if (bytes.byteLength < END_OF_DIRECTORY_SIZE || !isZip(bytes)) {
    throw new ZipError("invalid");
  }
  const data = view(bytes);
  const directory = readEndRecord(bytes, data);
  const entries: ZipEntry[] = [];
  const byName = new Map<string, ZipEntry>();
  let unpacked = 0;
  let offset = directory.offset;
  for (let index = 0; index < directory.count; index++) {
    const { entry, next } = readEntry(bytes, data, offset, directory);
    unpacked += entry.uncompressedSize;
    if (unpacked > MAX_ARCHIVE_UNPACKED_BYTES) {
      throw new ZipError("too_large");
    }
    const key = entry.name.toLowerCase();
    if (byName.has(key)) {
      // Two entries with one name: readers disagree on which one wins.
      throw new ZipError("invalid");
    }
    entries.push(entry);
    byName.set(key, entry);
    offset = next;
  }
  return {
    entries,
    find: (name) => byName.get(name.toLowerCase()) ?? null,
  };
}
