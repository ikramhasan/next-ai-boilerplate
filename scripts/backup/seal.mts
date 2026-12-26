/*
 * The encryption every backup object goes through. A sealed object holds one
 * JSON head and one payload, and nothing about them is readable, or can be
 * changed, cut short or swapped for another object, without the key.
 *
 *   magic "NABSEAL1" | key id (8) | salt (32) | chunk | chunk | ...
 *
 * - Each object has its own key: HKDF-SHA256(backup key, salt, context).
 *   The context names the object (`db:<id>`, `file:<key>`), so one object
 *   put in another's place does not open.
 * - The plaintext (head length as 4 bytes big-endian, head, payload) is cut
 *   into 1 MiB chunks, each AES-256-GCM with the 48-byte header as
 *   associated data. The nonce is the chunk's number plus a last byte that is
 *   1 for the final chunk only, so a missing end is noticed.
 * - The key id is derived from the key and reveals nothing about it: it lets
 *   a wrong key be told from a damaged file.
 *
 * Only `node:crypto`: a backup must open years from now.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const MAGIC = Buffer.from("NABSEAL1");
const HEADER_BYTES = 48;
const CHUNK_BYTES = 1024 * 1024;
const TAG_BYTES = 16;
const SEALED_CHUNK_BYTES = CHUNK_BYTES + TAG_BYTES;
const MAX_HEAD_BYTES = 256 * 1024 * 1024;

type Bytes = AsyncIterable<Uint8Array> | Iterable<Uint8Array>;

export class SealError extends Error {}

function keyId(key: Buffer): Buffer {
  return createHmac("sha256", key)
    .update("next-ai-boilerplate backup key id")
    .digest()
    .subarray(0, 8);
}

function objectKey(key: Buffer, salt: Buffer, context: string): Buffer {
  return Buffer.from(
    hkdfSync("sha256", key, salt, `next-ai-boilerplate backup ${context}`, 32),
  );
}

function nonce(index: number, final: boolean): Buffer {
  const value = Buffer.alloc(12);
  value.writeBigUInt64BE(BigInt(index), 3);
  value[11] = final ? 1 : 0;
  return value;
}

/**
 * Cut a stream into pieces of exactly `size` bytes; the last may be shorter.
 * `final` is known only once the stream ended, so a source that fails after
 * its last byte never yields a final piece.
 */
async function* pieces(
  source: Bytes,
  size: number,
): AsyncGenerator<{ bytes: Buffer; final: boolean }> {
  let waiting: Uint8Array[] = [];
  let length = 0;
  for await (const part of source) {
    waiting.push(part);
    length += part.length;
    if (length > size) {
      let all = Buffer.concat(waiting, length);
      // Keep at least one byte back: a full piece may be the last one.
      while (all.length > size) {
        yield { bytes: all.subarray(0, size), final: false };
        all = all.subarray(size);
      }
      waiting = [all];
      length = all.length;
    }
  }
  yield { bytes: Buffer.concat(waiting, length), final: true };
}

async function* withHead(head: Buffer, payload: Bytes) {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(head.length);
  yield size;
  yield head;
  yield* payload;
}

export async function* seal(
  payload: Bytes,
  options: { key: Buffer; context: string; head: unknown },
): AsyncGenerator<Buffer> {
  const salt = randomBytes(32);
  const header = Buffer.concat([MAGIC, keyId(options.key), salt]);
  const key = objectKey(options.key, salt, options.context);
  const head = Buffer.from(JSON.stringify(options.head));
  yield header;
  let index = 0;
  const plain = pieces(withHead(head, payload), CHUNK_BYTES);
  for await (const { bytes, final } of plain) {
    const cipher = createCipheriv("aes-256-gcm", key, nonce(index, final));
    cipher.setAAD(header);
    yield Buffer.concat([
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    index += 1;
  }
}

function keyFor(header: Buffer, keys: readonly Buffer[], context: string) {
  if (header.length < HEADER_BYTES || !header.subarray(0, 8).equals(MAGIC)) {
    throw new SealError("This is not one of our backup objects.");
  }
  const key = keys.find((candidate) =>
    keyId(candidate).equals(header.subarray(8, 16)),
  );
  if (!key) {
    throw new SealError(
      "This backup was encrypted with another key. Set BACKUP_ENCRYPTION_KEY to the key it was made with (several, separated by commas, are tried).",
    );
  }
  return objectKey(key, header.subarray(16, HEADER_BYTES), context);
}

async function* decrypt(
  source: Bytes,
  keys: readonly Buffer[],
  context: string,
): AsyncGenerator<Buffer> {
  const iterator = pieces(splitHeader(source), SEALED_CHUNK_BYTES);
  let header: Buffer | undefined;
  let key: Buffer | undefined;
  let index = 0;

  async function* splitHeader(input: Bytes) {
    let start: Buffer = Buffer.alloc(0);
    for await (const part of input) {
      if (header) {
        yield part;
        continue;
      }
      start = Buffer.concat([start, part]);
      if (start.length >= HEADER_BYTES) {
        header = start.subarray(0, HEADER_BYTES);
        key = keyFor(header, keys, context);
        yield start.subarray(HEADER_BYTES);
      }
    }
  }

  for await (const { bytes, final } of iterator) {
    if (!(header && key) || bytes.length < TAG_BYTES) {
      throw new SealError("The backup object is cut short.");
    }
    const decipher = createDecipheriv("aes-256-gcm", key, nonce(index, final), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(header);
    decipher.setAuthTag(bytes.subarray(-TAG_BYTES));
    let plain: Buffer;
    try {
      plain = Buffer.concat([
        decipher.update(bytes.subarray(0, -TAG_BYTES)),
        decipher.final(),
      ]);
    } catch {
      throw new SealError(
        "The backup object is damaged, cut short or not the one it claims to be.",
      );
    }
    yield plain;
    index += 1;
  }
}

/**
 * Open a sealed object. Read `body` to its end before trusting it: only the
 * end proves that nothing is missing.
 */
export async function open<Head>(
  source: Bytes,
  options: { keys: readonly Buffer[]; context: string },
): Promise<{ head: Head; body: AsyncGenerator<Buffer> }> {
  const plain = decrypt(source, options.keys, options.context);
  let start: Buffer = Buffer.alloc(0);
  let needed = 4;
  while (start.length < needed) {
    const next = await plain.next();
    if (next.done) {
      throw new SealError("The backup object is cut short.");
    }
    start = Buffer.concat([start, next.value]);
    if (needed === 4 && start.length >= 4) {
      needed += start.readUInt32BE(0);
      if (needed > MAX_HEAD_BYTES) {
        throw new SealError("The backup object's head is too large.");
      }
    }
  }
  const head = JSON.parse(start.subarray(4, needed).toString("utf8")) as Head;
  const rest = start.subarray(needed);
  async function* body() {
    yield rest;
    yield* plain;
  }
  return { head, body: body() };
}
