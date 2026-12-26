import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { open, seal } from "./seal.mts";

const MIB = 1024 * 1024;
const HEADER = 48;
const SEALED_CHUNK = MIB + 16;
const key = randomBytes(32);
const head = { name: "nüchtern" };

async function collect(source: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  for await (const part of source) {
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** In pieces that never line up with the chunks. */
function* cut(bytes: Buffer, size: number) {
  for (let at = 0; at < bytes.length; at += size) {
    yield bytes.subarray(at, at + size);
  }
}

const sealed = (payload: Buffer) =>
  collect(seal(cut(payload, 70_001), { key, context: "db:a", head }));

async function opened(bytes: Buffer, keys = [key], context = "db:a") {
  const result = await open(cut(bytes, 33_333), { keys, context });
  return { head: result.head, payload: await collect(result.body) };
}

// The head and its length come first in the plaintext.
const lead = 4 + Buffer.byteLength(JSON.stringify(head));

describe("sealed objects", () => {
  it.each([
    0,
    1,
    MIB - lead - 1,
    MIB - lead,
    MIB - lead + 1,
    2 * MIB - lead,
    3 * MIB + 5,
  ])("give back a payload of %i bytes", async (size) => {
    const payload = randomBytes(size);
    const result = await opened(await sealed(payload));
    expect(result.head).toEqual(head);
    expect(result.payload.equals(payload)).toBe(true);
  });

  it("open with any of several keys, and name a wrong one", async () => {
    const bytes = await sealed(Buffer.from("x"));
    const other = randomBytes(32);
    await expect(opened(bytes, [other, key])).resolves.toBeDefined();
    await expect(opened(bytes, [other])).rejects.toThrow("another key");
  });

  it("do not open as another object", async () => {
    const bytes = await sealed(Buffer.from("x"));
    await expect(opened(bytes, [key], "db:b")).rejects.toThrow("damaged");
  });

  it("notice every kind of damage", async () => {
    const bytes = await sealed(randomBytes(3 * MIB));
    const damaged = {
      "a byte in the header's salt": 20,
      "a byte in the first chunk": HEADER + 10,
      "a byte in a later chunk": HEADER + 2 * SEALED_CHUNK + 5,
      "the last byte": bytes.length - 1,
    };
    for (const [what, at] of Object.entries(damaged)) {
      const copy = Buffer.from(bytes);
      copy[at] = (copy[at] ?? 0) ^ 1;
      await expect(opened(copy), what).rejects.toThrow("damaged");
    }
    const chunk = (index: number) =>
      bytes.subarray(
        HEADER + index * SEALED_CHUNK,
        HEADER + (index + 1) * SEALED_CHUNK,
      );
    const header = bytes.subarray(0, HEADER);
    const rearranged = {
      "cut between chunks": [header, chunk(0), chunk(1)],
      "cut inside a chunk": [header, chunk(0), chunk(1).subarray(0, 500)],
      "chunks in another order": [
        header,
        chunk(1),
        chunk(0),
        chunk(2),
        chunk(3),
      ],
      "a chunk left out": [header, chunk(0), chunk(2), chunk(3)],
      "something added": [bytes, Buffer.from("more")],
      "only a header": [header],
    };
    for (const [what, parts] of Object.entries(rearranged)) {
      await expect(opened(Buffer.concat(parts)), what).rejects.toThrow(
        /damaged|cut short/,
      );
    }
    await expect(opened(Buffer.alloc(0))).rejects.toThrow("cut short");
    await expect(opened(Buffer.alloc(100))).rejects.toThrow("not one of our");
  });

  it("never finish when the source fails", async () => {
    async function* failing() {
      yield Buffer.from("half a dump");
      throw new Error("pg_dump failed");
    }
    await expect(
      collect(seal(failing(), { key, context: "db:a", head })),
    ).rejects.toThrow("pg_dump failed");
  });
});
