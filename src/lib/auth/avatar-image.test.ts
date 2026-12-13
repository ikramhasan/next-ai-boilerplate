// @vitest-environment node
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { AVATAR_MAX_BYTES, AvatarImageError, processAvatar } = await import(
  "@/lib/auth/avatar-image"
);

async function image(
  format: "png" | "jpeg" | "webp" | "gif",
  width = 800,
  height = 600,
) {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: "#ff8800" },
    })
      .toFormat(format)
      .toBuffer(),
  );
}

async function rejection(input: Uint8Array) {
  try {
    await processAvatar(input);
  } catch (error) {
    expect(error).toBeInstanceOf(AvatarImageError);
    return (error as InstanceType<typeof AvatarImageError>).code;
  }
  throw new Error("expected a rejection");
}

describe("processAvatar", () => {
  it.each(["png", "jpeg", "webp", "gif"] as const)(
    "turns a %s into a 512px square WebP",
    async (format) => {
      const output = await processAvatar(await image(format));
      const meta = await sharp(output).metadata();
      expect(meta.format).toBe("webp");
      expect([meta.width, meta.height]).toEqual([512, 512]);
    },
  );

  it("strips metadata", async () => {
    const withExif = new Uint8Array(
      await sharp({
        create: { width: 64, height: 64, channels: 3, background: "#000" },
      })
        .jpeg()
        .withExif({ IFD0: { Copyright: "gps-and-camera-secret" } })
        .toBuffer(),
    );
    const output = await processAvatar(withExif);
    expect((await sharp(output).metadata()).exif).toBeUndefined();
    expect(output.includes(Buffer.from("gps-and-camera-secret"))).toBe(false);
  });

  it("decides the type from the bytes, not a name or MIME type", async () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
    );
    expect(await rejection(svg)).toBe("unsupported");
    const html = new TextEncoder().encode("<html><body>hi</body></html>");
    expect(await rejection(html)).toBe("invalid");
    const tiff = new Uint8Array(
      await sharp({
        create: { width: 8, height: 8, channels: 3, background: "#000" },
      })
        .tiff()
        .toBuffer(),
    );
    expect(await rejection(tiff)).toBe("unsupported");
  });

  it("rejects empty, truncated and oversized input", async () => {
    expect(await rejection(new Uint8Array())).toBe("invalid");
    const png = await image("png");
    expect(await rejection(png.slice(0, 40))).toBe("invalid");
    expect(await rejection(new Uint8Array(AVATAR_MAX_BYTES + 1))).toBe(
      "too_large",
    );
  });

  it("refuses a decompression bomb before decoding it", async () => {
    // A tiny valid PNG whose header claims 20,000 × 20,000 pixels (400 MP).
    const bomb = Buffer.from(await image("png", 8, 8));
    bomb.writeUInt32BE(20_000, 16);
    bomb.writeUInt32BE(20_000, 20);
    bomb.writeUInt32BE(crc32(bomb.subarray(12, 29)), 29);
    expect(bomb.byteLength).toBeLessThan(AVATAR_MAX_BYTES);
    const code = await rejection(new Uint8Array(bomb));
    expect(["too_large", "invalid"]).toContain(code);
  });
});
