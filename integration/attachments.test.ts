import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { crc32, deflateSync } from "node:zlib";
import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { closeDb, db } from "@/db/client";
import { attachment } from "@/db/schema/attachment";
import { cleanupUnattachedAttachments } from "@/lib/attachments/cleanup";
import {
  ATTACHMENT_QUOTA_BYTES,
  MAX_CONVERSION_MARKUP_BYTES,
} from "@/lib/attachments/limits";
import {
  attachmentIdFromUrl,
  deleteChatAttachments,
  linkAttachmentsToMessage,
  loadAttachmentForModel,
  verifyAttachmentsOwned,
} from "@/lib/attachments/model";
import {
  attachmentBytesUsed,
  deleteAllUserAttachments,
} from "@/lib/attachments/store";
import { buildZip } from "@/lib/attachments/test-zip";
import {
  attachmentsPrefix,
  newAttachmentKey,
  storedStorageKey,
} from "@/lib/storage/keys";
import { deletePrefix, getObject, putObject } from "@/lib/storage/s3";
import {
  authFetch,
  BASE,
  type Browser,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

vi.mock("next/headers", () => import("./next-headers-mock"));

// Sign-up waits for Turnstile, Have I Been Pwned and scrypt.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

type TestUser = Awaited<ReturnType<typeof createVerifiedUser>>;
let alice: TestUser;
let bob: TestUser;
const userIds: string[] = [];

const uploadRoute = () => import("@/app/api/attachments/route");
const itemRoute = () => import("@/app/api/attachments/[id]/route");

beforeAll(async () => {
  await clearRateLimits();
  alice = await createVerifiedUser("attach-a");
  bob = await createVerifiedUser("attach-b");
  userIds.push(alice.id, bob.id);
});

beforeEach(async () => {
  await clearRateLimits();
});

afterAll(async () => {
  for (const id of userIds) {
    await deleteAllUserAttachments(id).catch(() => undefined);
  }
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

// --- Request helpers ---------------------------------------------------------

type UploadOptions = {
  filename?: string;
  /** Overrides the Content-Length header; `null` omits it. */
  contentLength?: string | null;
  headers?: Record<string, string>;
};

async function upload(
  as: Browser,
  body: Uint8Array | ReadableStream<Uint8Array>,
  options: UploadOptions = {},
): Promise<Response> {
  const headers = as.headers({
    "content-type": "application/octet-stream",
    "x-filename": encodeURIComponent(options.filename ?? "file.bin"),
    ...options.headers,
  });
  const natural = body instanceof Uint8Array ? String(body.byteLength) : null;
  const length =
    options.contentLength === undefined ? natural : options.contentLength;
  if (length !== null) {
    headers.set("content-length", length);
  }
  setRequestHeaders(headers);
  const { POST } = await uploadRoute();
  return POST(
    new Request(`${BASE}/api/attachments`, {
      method: "POST",
      headers,
      body,
      duplex: "half",
    } as RequestInit),
    {},
  );
}

type Uploaded = {
  id: string;
  url: string;
  thumbnailUrl: string | null;
  mediaType: string;
  size: number;
  pages: number | null;
  truncated: boolean;
  width: number | null;
  height: number | null;
  filename: string;
  animated: boolean;
};

async function uploadOk(
  as: Browser,
  body: Uint8Array,
  options: UploadOptions = {},
): Promise<Uploaded> {
  const response = await upload(as, body, options);
  if (response.status !== 201) {
    throw new Error(`upload: ${response.status} ${await response.text()}`);
  }
  return (await response.json()) as Uploaded;
}

async function get(
  as: Browser | null,
  id: string,
  {
    query = "",
    headers = {},
  }: { query?: string; headers?: Record<string, string> } = {},
): Promise<Response> {
  const requestHeaders = as ? as.headers(headers) : new Headers(headers);
  setRequestHeaders(requestHeaders);
  const { GET } = await itemRoute();
  return GET(
    new Request(`${BASE}/api/attachments/${id}${query}`, {
      headers: requestHeaders,
    }),
    { params: Promise.resolve({ id }) },
  );
}

async function remove(as: Browser, id: string): Promise<Response> {
  const headers = as.headers();
  setRequestHeaders(headers);
  const { DELETE } = await itemRoute();
  return DELETE(
    new Request(`${BASE}/api/attachments/${id}`, { method: "DELETE", headers }),
    { params: Promise.resolve({ id }) },
  );
}

const bytesOf = async (response: Response) =>
  new Uint8Array(await response.arrayBuffer());

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: string }).error;

// --- Fixtures ----------------------------------------------------------------

async function image(
  format: "png" | "jpeg" | "webp" | "gif",
  width = 800,
  height = 600,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: "#3366ff" },
    })
      .toFormat(format)
      .toBuffer(),
  );
}

async function jpegWithGps(width = 4000, height = 3000): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: "#228844" },
    })
      .jpeg()
      .withExif({
        IFD0: { Copyright: "secret-camera-owner" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
      })
      .toBuffer(),
  );
}

const latin1 = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));

function concat(...parts: Uint8Array[]): Uint8Array {
  return new Uint8Array(Buffer.concat(parts));
}

/** A small PDF with `pages` blank pages (the converter counts them). */
function pdf(body = "", pages = 1): Uint8Array {
  const kids = Array.from({ length: pages }, (_, index) => `${index + 3} 0 R`);
  const pageObjects = kids
    .map(
      (_kid, index) =>
        `${index + 3} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n`,
    )
    .join("");
  return latin1(
    "%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n" +
      `2 0 obj\n<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>\nendobj\n` +
      pageObjects +
      body +
      "xref\n0 3\ntrailer\n<< /Root 1 0 R /Size 3 >>\nstartxref\n9\n%%EOF\n",
  );
}

/** A tiny PNG whose header claims `width` × `height` pixels. */
function pngClaiming(width: number, height: number): Uint8Array {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(typed));
    return Buffer.concat([length, typed, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // bit depth
  ihdr.writeUInt8(0, 9); // greyscale
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(Buffer.alloc(width + 1))),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

const latin1Text = (bytes: Uint8Array | null) =>
  Buffer.from(bytes ?? []).toString("latin1");

const includes = (haystack: Uint8Array, needle: string) =>
  Buffer.from(haystack).includes(needle);

// --- Tests -------------------------------------------------------------------

describe("upload and serve", () => {
  it("re-encodes a large JPEG: downscaled, metadata stripped, thumbnail", async () => {
    const created = await uploadOk(alice.browser, await jpegWithGps(), {
      filename: "Holiday photo.JPG",
      headers: { "content-type": "image/jpeg" },
    });
    expect(created.url).toBe(`/api/attachments/${created.id}`);
    expect(created.mediaType).toBe("image/webp");
    expect(created.filename).toBe("Holiday photo.webp");
    expect(created.pages).toBeNull();
    expect([created.width, created.height]).toEqual([2576, 1932]);
    expect(created.animated).toBe(false);
    expect(created.thumbnailUrl).toBe(
      `/api/attachments/${created.id}?variant=thumbnail`,
    );

    const response = await get(alice.browser, created.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("content-disposition")).toBe("inline");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; sandbox",
    );
    const served = await bytesOf(response);
    expect(served.byteLength).toBe(created.size);
    expect(served.byteLength).toBeLessThanOrEqual(5 * 1024 * 1024);
    const meta = await sharp(served).metadata();
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([2576, 1932]);
    expect(meta.exif).toBeUndefined();
    expect(includes(served, "secret-camera-owner")).toBe(false);

    const thumb = await get(alice.browser, created.id, {
      query: "?variant=thumbnail",
    });
    expect(thumb.status).toBe(200);
    const thumbMeta = await sharp(await bytesOf(thumb)).metadata();
    expect([thumbMeta.width, thumbMeta.height]).toEqual([512, 384]);
    expect(thumb.headers.get("etag")).not.toBe(response.headers.get("etag"));
  });

  it.each(["png", "webp", "gif"] as const)(
    "accepts a %s and keeps small images at their size",
    async (format) => {
      const created = await uploadOk(
        alice.browser,
        await image(format, 320, 200),
        {
          filename: `small.${format}`,
        },
      );
      expect(created.mediaType).toBe("image/webp");
      expect([created.width, created.height]).toEqual([320, 200]);
    },
  );

  it("keeps only the first frame of an animated GIF and says so", async () => {
    const frame = (background: string) =>
      sharp({ create: { width: 64, height: 48, channels: 3, background } })
        .png()
        .toBuffer();
    const gif = new Uint8Array(
      await sharp([await frame("#ff0000"), await frame("#0000ff")], {
        join: { animated: true },
      })
        .gif()
        .toBuffer(),
    );
    expect((await sharp(gif).metadata()).pages).toBe(2);
    const created = await uploadOk(alice.browser, gif, { filename: "a.gif" });
    expect(created.animated).toBe(true);
    const served = await bytesOf(await get(alice.browser, created.id));
    const meta = await sharp(served).metadata();
    expect(meta.pages ?? 1).toBe(1);
    expect([meta.width, meta.height]).toEqual([64, 48]);
    const { dominant } = await sharp(served).stats();
    expect(dominant.r).toBeGreaterThan(200);
    expect(dominant.b).toBeLessThan(50);
  });

  it("stores a PDF byte for byte and only ever serves it as a download", async () => {
    const original = pdf("% <html><script>alert(document.cookie)</script>\n");
    const created = await uploadOk(alice.browser, original, {
      filename: "../../Q3 <report>.html",
      headers: { "content-type": "text/html" },
    });
    expect(created.mediaType).toBe("application/pdf");
    expect(created.filename).toBe("Q3 _report_.pdf");
    expect(created.pages).toBe(1);
    expect(created.truncated).toBe(false);
    expect(created.width).toBeNull();
    expect(created.thumbnailUrl).toBeNull();

    const response = await get(alice.browser, created.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="Q3 _report_.pdf"; filename*=UTF-8''Q3%20_report_.pdf`,
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain(
      "sandbox",
    );
    expect(
      Buffer.from(await bytesOf(response)).equals(Buffer.from(original)),
    ).toBe(true);
    const thumb = await get(alice.browser, created.id, {
      query: "?variant=thumbnail",
    });
    expect(thumb.status).toBe(404);
  });

  it("answers conditional requests with 304, but only to the owner", async () => {
    const created = await uploadOk(alice.browser, await image("png"));
    const first = await get(alice.browser, created.id);
    const etag = first.headers.get("etag") ?? "";
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    await first.arrayBuffer();
    const again = await get(alice.browser, created.id, {
      headers: { "if-none-match": etag },
    });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    const weak = await get(alice.browser, created.id, {
      headers: { "if-none-match": `W/${etag}` },
    });
    expect(weak.status).toBe(304);
    const asBob = await get(bob.browser, created.id, {
      headers: { "if-none-match": etag },
    });
    expect(asBob.status).toBe(404);
  });
});

describe("rejections", () => {
  it.each([
    [
      "an SVG with script",
      latin1(
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>',
      ),
      "evil.svg",
    ],
    [
      "HTML renamed to .png",
      latin1("<!doctype html><script>alert(document.cookie)</script>"),
      "cat.png",
    ],
    ["text without a text extension", latin1("hello"), "notes.xyz"],
    [
      "a TIFF",
      new Uint8Array([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0, 0, 0]),
      "scan.tiff",
    ],
  ])("refuses %s as unsupported (415)", async (_label, body, filename) => {
    const response = await upload(alice.browser, body, {
      filename,
      headers: { "content-type": "image/png" },
    });
    expect(response.status).toBe(415);
    expect(await errorOf(response)).toBe("unsupported_type");
  });

  it("refuses content whose signature and real format disagree", async () => {
    const png = await image("png", 32, 32);
    const disguised = concat(latin1("GIF89a"), png.subarray(6));
    const response = await upload(alice.browser, disguised, {
      filename: "x.gif",
    });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("invalid_file");
  });

  it("refuses a truncated image", async () => {
    const jpeg = await image("jpeg", 400, 300);
    const response = await upload(alice.browser, jpeg.subarray(0, 300));
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("invalid_file");
  });

  it("refuses decompression bombs before decoding", async () => {
    for (const [width, height] of [
      [50_000, 50_000],
      [13_000, 10],
    ] as const) {
      const response = await upload(alice.browser, pngClaiming(width, height));
      expect(response.status).toBe(413);
      expect(await errorOf(response)).toBe("too_many_pixels");
    }
  });

  it("refuses an empty body, a missing length and an oversized declaration", async () => {
    const empty = await upload(alice.browser, new Uint8Array(0));
    expect(empty.status).toBe(400);
    expect(await errorOf(empty)).toBe("empty_file");

    const noLength = await upload(alice.browser, await image("png"), {
      contentLength: null,
    });
    expect(noLength.status).toBe(411);
    expect(await errorOf(noLength)).toBe("length_required");

    const bogus = await upload(alice.browser, await image("png"), {
      contentLength: "12abc",
    });
    expect(bogus.status).toBe(411);

    const huge = await upload(alice.browser, await image("png"), {
      contentLength: String(20 * 1024 * 1024 + 1),
    });
    expect(huge.status).toBe(413);
    expect(await errorOf(huge)).toBe("too_large");
  });

  it("stops reading a body larger than its Content-Length", async () => {
    const png = await image("png");
    const response = await upload(alice.browser, png, {
      contentLength: String(png.byteLength - 10),
    });
    expect(response.status).toBe(413);
    expect(await errorOf(response)).toBe("too_large");

    const short = await upload(alice.browser, png, {
      contentLength: String(png.byteLength + 10),
    });
    expect(short.status).toBe(400);
    expect(await errorOf(short)).toBe("invalid_body");
  });

  it("refuses a chunked upload of unknown length", async () => {
    const png = await image("png");
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(png.subarray(0, 100));
        controller.enqueue(png.subarray(100));
        controller.close();
      },
    });
    const response = await upload(alice.browser, stream, {
      headers: { "transfer-encoding": "chunked" },
    });
    expect(response.status).toBe(411);
  });

  it("refuses an encrypted, a truncated and a disguised PDF", async () => {
    const encrypted = await upload(
      alice.browser,
      pdf("3 0 obj\n<< /Filter /Standard /V 2 >>\nendobj\n/Encrypt 3 0 R\n"),
    );
    expect(encrypted.status).toBe(400);
    expect(await errorOf(encrypted)).toBe("encrypted_pdf");

    const whole = pdf();
    const truncated = await upload(
      alice.browser,
      whole.subarray(0, whole.byteLength - 30),
    );
    expect(truncated.status).toBe(400);
    expect(await errorOf(truncated)).toBe("invalid_file");

    const htmlFirst = await upload(
      alice.browser,
      concat(latin1("<html>"), pdf()),
    );
    expect(htmlFirst.status).toBe(415);
  });

  it("refuses an undecodable filename header", async () => {
    const png = await image("png");
    const headers = alice.browser.headers({
      "content-length": String(png.byteLength),
      "x-filename": "%E0%A4%A",
    });
    setRequestHeaders(headers);
    const { POST } = await uploadRoute();
    const response = await POST(
      new Request(`${BASE}/api/attachments`, {
        method: "POST",
        headers,
        body: png,
      }),
      {},
    );
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("invalid_filename");
  });

  it("strips polyglot tails: trailing HTML and an embedded PDF", async () => {
    const png = await image("png", 100, 100);
    const polyglot = concat(
      png,
      latin1("<html><script>alert(1)</script></html>"),
      pdf(),
    );
    const created = await uploadOk(alice.browser, polyglot, {
      filename: "poly.png",
    });
    expect(created.mediaType).toBe("image/webp");
    const served = await bytesOf(await get(alice.browser, created.id));
    expect(includes(served, "<script>")).toBe(false);
    expect(includes(served, "%PDF")).toBe(false);
  });

  it("sanitises hostile filenames", async () => {
    const created = await uploadOk(alice.browser, await image("png"), {
      filename: "..\\..\\evil‮gpj.exe\u0000\r\nX-Injected: 1.png",
    });
    expect(created.filename).toBe("evilgpj.exeX-Injected_ 1.webp");
    const [row] = await db
      .select({ storageKey: attachment.storageKey })
      .from(attachment)
      .where(eq(attachment.id, created.id));
    expect(row?.storageKey).toMatch(
      new RegExp(`^attachments/${alice.id}/[0-9a-f-]{36}$`),
    );
  });
});

describe("access control", () => {
  it("makes another user's attachment indistinguishable from a missing one", async () => {
    const mine = await uploadOk(alice.browser, await image("png"));
    const asBob = await get(bob.browser, mine.id);
    const missing = await get(bob.browser, crypto.randomUUID());
    const malformed = await get(bob.browser, "../../etc/passwd");
    for (const response of [asBob, missing, malformed]) {
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    const bodies = await Promise.all(
      [asBob, missing, malformed].map((response) => response.text()),
    );
    expect(new Set(bodies)).toEqual(new Set(['{"error":"not_found"}']));

    const thumbAsBob = await get(bob.browser, mine.id, {
      query: "?variant=thumbnail",
    });
    expect(thumbAsBob.status).toBe(404);
    const deleteAsBob = await remove(bob.browser, mine.id);
    expect(deleteAsBob.status).toBe(404);
    expect((await get(alice.browser, mine.id)).status).toBe(200);
  });

  it("refuses anonymous reads and cross-origin uploads and deletes", async () => {
    const mine = await uploadOk(alice.browser, await image("png"));
    const anonymous = await get(null, mine.id);
    expect(anonymous.status).toBe(401);

    const crossOrigin = await upload(alice.browser, await image("png"), {
      headers: { origin: "https://evil.example" },
    });
    expect(crossOrigin.status).toBe(403);

    const headers = alice.browser.headers({ origin: "https://evil.example" });
    setRequestHeaders(headers);
    const { DELETE } = await itemRoute();
    const crossDelete = await DELETE(
      new Request(`${BASE}/api/attachments/${mine.id}`, {
        method: "DELETE",
        headers,
      }),
      { params: Promise.resolve({ id: mine.id }) },
    );
    expect(crossDelete.status).toBe(403);
    expect((await get(alice.browser, mine.id)).status).toBe(200);
  });

  it("deletes an unattached upload but not one linked to a message", async () => {
    const loose = await uploadOk(alice.browser, await image("png"));
    const [row] = await db
      .select({
        storageKey: attachment.storageKey,
        thumbnailKey: attachment.thumbnailKey,
      })
      .from(attachment)
      .where(eq(attachment.id, loose.id));
    const deleted = await remove(alice.browser, loose.id);
    expect(deleted.status).toBe(204);
    expect((await get(alice.browser, loose.id)).status).toBe(404);
    expect(await getObject(storedStorageKey(row?.storageKey ?? ""))).toBeNull();
    expect(
      await getObject(storedStorageKey(row?.thumbnailKey ?? "")),
    ).toBeNull();
    expect((await remove(alice.browser, loose.id)).status).toBe(404);

    const linked = await uploadOk(alice.browser, await image("png"));
    await linkAttachmentsToMessage({
      userId: alice.id,
      chatId: crypto.randomUUID(),
      messageId: crypto.randomUUID(),
      attachmentIds: [linked.id],
    });
    const refused = await remove(alice.browser, linked.id);
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("attached");
  });
});

describe("rate limit and quota", () => {
  it("limits uploads per user", async () => {
    const { consumeRateLimit } = await import("@/lib/auth/rate-limit");
    for (let index = 0; index < 100; index++) {
      await consumeRateLimit(`attachments:upload:${alice.id}`, {
        window: 3600,
        max: 100,
      });
    }
    const response = await upload(alice.browser, await image("png"));
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("caps uploads in flight per user", async () => {
    const png = await image("png");
    const releases: (() => void)[] = [];
    // Four uploads whose bodies stall until released.
    const stalled = Array.from({ length: 4 }, () => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(png.subarray(0, 10));
          releases.push(() => {
            controller.enqueue(png.subarray(10));
            controller.close();
          });
        },
      });
      return upload(alice.browser, body, {
        contentLength: String(png.byteLength),
      });
    });
    // Each stalled upload takes its slot after a few database round trips.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const fifth = await upload(alice.browser, png);
    expect(fifth.status).toBe(429);
    expect(await errorOf(fifth)).toBe("too_many_uploads");
    for (const release of releases) {
      release();
    }
    const statuses = (await Promise.all(stalled)).map((r) => r.status);
    expect(statuses).toEqual([201, 201, 201, 201]);
    // Slots are released afterwards.
    expect((await upload(alice.browser, png)).status).toBe(201);
  });

  it("cannot be overshot by parallel uploads", async () => {
    const file = pdf(`% ${"x".repeat(50_000)}\n`);
    // Fill bob's quota so exactly one more file fits.
    const fillerKey = newAttachmentKey(bob.id);
    const [filler] = await db
      .insert(attachment)
      .values({
        userId: bob.id,
        storageKey: fillerKey,
        filename: "filler.pdf",
        mediaType: "application/pdf",
        byteSize: ATTACHMENT_QUOTA_BYTES - Math.floor(file.byteLength * 1.5),
        contentHash: "0".repeat(64),
        status: "ready",
      })
      .returning({ id: attachment.id });
    try {
      const responses = await Promise.all(
        Array.from({ length: 4 }, () => upload(bob.browser, file)),
      );
      const statuses = responses.map((response) => response.status).sort();
      expect(statuses).toEqual([201, 413, 413, 413]);
      const errors = await Promise.all(
        responses
          .filter((response) => response.status === 413)
          .map((response) => errorOf(response)),
      );
      expect(new Set(errors)).toEqual(new Set(["quota_exceeded"]));

      // Now full: refused before the body is even read.
      const early = await upload(bob.browser, file);
      expect(early.status).toBe(413);
      expect(await errorOf(early)).toBe("quota_exceeded");
    } finally {
      await db.delete(attachment).where(eq(attachment.id, filler?.id ?? ""));
    }
  });
});

describe("model access", () => {
  it("returns byte-identical stored data, only to the owner", async () => {
    const created = await uploadOk(
      alice.browser,
      await jpegWithGps(1200, 900),
      {
        filename: "for-claude.jpg",
      },
    );
    const first = await loadAttachmentForModel({
      attachmentId: created.id,
      userId: alice.id,
    });
    const second = await loadAttachmentForModel({
      attachmentId: created.id,
      userId: alice.id,
    });
    expect(first?.mediaType).toBe("image/webp");
    expect(first?.filename).toBe("for-claude.webp");
    expect(first?.data.byteLength).toBe(created.size);
    expect(
      Buffer.from(first?.data ?? []).equals(Buffer.from(second?.data ?? [])),
    ).toBe(true);
    const served = await bytesOf(await get(alice.browser, created.id));
    expect(Buffer.from(served).equals(Buffer.from(first?.data ?? []))).toBe(
      true,
    );

    expect(
      await loadAttachmentForModel({
        attachmentId: created.id,
        userId: bob.id,
      }),
    ).toBeNull();
    expect(
      await loadAttachmentForModel({
        attachmentId: crypto.randomUUID(),
        userId: alice.id,
      }),
    ).toBeNull();
    expect(
      await loadAttachmentForModel({ attachmentId: "nope", userId: alice.id }),
    ).toBeNull();
    expect(attachmentIdFromUrl(created.url)).toBe(created.id);
  });

  it("does not load a pending upload", async () => {
    const [row] = await db
      .insert(attachment)
      .values({
        userId: alice.id,
        storageKey: newAttachmentKey(alice.id),
        filename: "pending.pdf",
        mediaType: "application/pdf",
        byteSize: 10,
        contentHash: "0".repeat(64),
      })
      .returning({ id: attachment.id });
    const id = row?.id ?? "";
    expect(
      await loadAttachmentForModel({ attachmentId: id, userId: alice.id }),
    ).toBeNull();
    expect((await get(alice.browser, id)).status).toBe(404);
    expect(
      await verifyAttachmentsOwned({ userId: alice.id, attachmentIds: [id] }),
    ).toBe(false);
    await db.delete(attachment).where(eq(attachment.id, id));
  });

  it("checks ownership of several ids and links only the user's own", async () => {
    const a1 = await uploadOk(alice.browser, await image("png"));
    const a2 = await uploadOk(alice.browser, await image("png"));
    const b1 = await uploadOk(bob.browser, await image("png"));

    const verify = (attachmentIds: string[]) =>
      verifyAttachmentsOwned({ userId: alice.id, attachmentIds });
    expect(await verify([a1.id, a2.id])).toBe(true);
    expect(await verify([])).toBe(true);
    expect(await verify([a1.id, b1.id])).toBe(false);
    expect(await verify([a1.id, a1.id])).toBe(false);
    expect(await verify([a1.id, "not-a-uuid"])).toBe(false);
    expect(await verify([a1.id, crypto.randomUUID()])).toBe(false);
    expect(
      await verify(Array.from({ length: 11 }, () => crypto.randomUUID())),
    ).toBe(false);

    const chatId = crypto.randomUUID();
    const messageId = crypto.randomUUID();
    const linked = await linkAttachmentsToMessage({
      userId: alice.id,
      chatId,
      messageId,
      attachmentIds: [a1.id, a2.id, b1.id],
    });
    expect(linked.sort()).toEqual([a1.id, a2.id].sort());
    // Already linked: a second message cannot take them over.
    expect(
      await linkAttachmentsToMessage({
        userId: alice.id,
        chatId,
        messageId: crypto.randomUUID(),
        attachmentIds: [a1.id],
      }),
    ).toEqual([]);
    const rows = await db
      .select({ id: attachment.id, messageId: attachment.messageId })
      .from(attachment)
      .where(inArray(attachment.id, [a1.id, a2.id, b1.id]));
    const byId = new Map(rows.map((row) => [row.id, row.messageId]));
    expect(byId.get(a1.id)).toBe(messageId);
    expect(byId.get(b1.id)).toBeNull();
    // Linked attachments still pass the ownership check (re-sent history).
    expect(await verify([a1.id])).toBe(true);

    // Deleting the chat removes its attachments, rows and objects.
    const [stored] = await db
      .select({ storageKey: attachment.storageKey })
      .from(attachment)
      .where(eq(attachment.id, a1.id));
    expect(await deleteChatAttachments({ chatId, userId: bob.id })).toBe(0);
    expect(await deleteChatAttachments({ chatId, userId: alice.id })).toBe(2);
    expect((await get(alice.browser, a1.id)).status).toBe(404);
    expect(
      await getObject(storedStorageKey(stored?.storageKey ?? "")),
    ).toBeNull();
    expect((await get(bob.browser, b1.id)).status).toBe(200);
  });
});

describe("lifecycle", () => {
  it("cleans up old unattached uploads, and nothing else", async () => {
    const old = await uploadOk(alice.browser, await image("png"));
    const fresh = await uploadOk(alice.browser, await image("png"));
    const oldLinked = await uploadOk(alice.browser, await image("png"));
    await linkAttachmentsToMessage({
      userId: alice.id,
      chatId: crypto.randomUUID(),
      messageId: crypto.randomUUID(),
      attachmentIds: [oldLinked.id],
    });
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await db
      .update(attachment)
      .set({ createdAt: twoDaysAgo })
      .where(inArray(attachment.id, [old.id, oldLinked.id]));
    const [oldRow] = await db
      .select({
        storageKey: attachment.storageKey,
        thumbnailKey: attachment.thumbnailKey,
      })
      .from(attachment)
      .where(eq(attachment.id, old.id));

    expect(await cleanupUnattachedAttachments()).toBeGreaterThanOrEqual(1);

    expect((await get(alice.browser, old.id)).status).toBe(404);
    expect(
      await getObject(storedStorageKey(oldRow?.storageKey ?? "")),
    ).toBeNull();
    expect(
      await getObject(storedStorageKey(oldRow?.thumbnailKey ?? "")),
    ).toBeNull();
    expect((await get(alice.browser, fresh.id)).status).toBe(200);
    expect((await get(alice.browser, oldLinked.id)).status).toBe(200);
  });

  it("removes a deleted account's objects", async () => {
    const carol = await createVerifiedUser("attach-c");
    userIds.push(carol.id);
    await uploadOk(carol.browser, await image("png"));
    await uploadOk(carol.browser, pdf());
    // An object with no row (an orphan) under the prefix goes too.
    await putObject({
      key: newAttachmentKey(carol.id),
      body: latin1("orphan"),
      contentType: "application/octet-stream",
      contentLength: 6,
    });
    const deleted = await authFetch(carol.browser, "/delete-user", {
      body: { password: carol.password },
    });
    expect(deleted.status).toBe(200);
    expect(
      await db.select().from(attachment).where(eq(attachment.userId, carol.id)),
    ).toHaveLength(0);
    expect(await deletePrefix(attachmentsPrefix(carol.id))).toBe(0);
  });
});

// --- Documents ---------------------------------------------------------------

const fixture = (name: string) =>
  new Uint8Array(readFileSync(`test-fixtures/attachments/${name}`));

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const PPTX =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

async function rowOf(id: string) {
  const [row] = await db.select().from(attachment).where(eq(attachment.id, id));
  if (!row) {
    throw new Error(`no row for ${id}`);
  }
  return row;
}

async function storedBytes(key: string | null): Promise<Uint8Array | null> {
  const object = await getObject(storedStorageKey(key ?? ""));
  return object
    ? new Uint8Array(await new Response(object.body).arrayBuffer())
    : null;
}

const same = (a: Uint8Array | null | undefined, b: Uint8Array) =>
  a !== null && a !== undefined && Buffer.from(a).equals(Buffer.from(b));

const rowCount = async (userId: string) =>
  (
    await db
      .select({ id: attachment.id })
      .from(attachment)
      .where(eq(attachment.userId, userId))
  ).length;

/** A TCP port nothing listens on (taken from the OS, then released). */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** A Word document with `pages` pages (page breaks), built in memory. */
function docxWithPages(pages: number): Uint8Array {
  const paragraph =
    '<w:p><w:r><w:t>Page</w:t></w:r><w:r><w:br w:type="page"/></w:r></w:p>';
  return buildZip([
    {
      name: "[Content_Types].xml",
      data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: "_rels/.rels",
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: "word/document.xml",
      data: `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraph.repeat(pages - 1)}<w:p><w:r><w:t>Last</w:t></w:r></w:p></w:body></w:document>`,
    },
  ]);
}

describe("documents", () => {
  it("converts a Word file to PDF for the model and keeps the upload", async () => {
    const original = fixture("report.docx");
    const before = await attachmentBytesUsed(alice.id);
    const created = await uploadOk(alice.browser, original, {
      filename: "Quarterly report.docx",
    });
    expect(created).toMatchObject({
      mediaType: DOCX,
      filename: "Quarterly report.docx",
      pages: 2,
      truncated: false,
      width: null,
      thumbnailUrl: null,
    });

    const row = await rowOf(created.id);
    expect(row).toMatchObject({
      mediaType: "application/pdf",
      pageCount: 2,
      originalByteSize: original.byteLength,
      byteSize: created.size,
    });
    expect(row.originalKey).toMatch(
      new RegExp(`^attachments/${alice.id}/[0-9a-f-]{36}$`),
    );
    const model = await storedBytes(row.storageKey);
    expect(latin1Text(model).startsWith("%PDF-")).toBe(true);
    expect(same(await storedBytes(row.originalKey), original)).toBe(true);
    expect(await attachmentBytesUsed(alice.id)).toBe(
      before + row.byteSize + original.byteLength,
    );

    const forModel = await loadAttachmentForModel({
      attachmentId: created.id,
      userId: alice.id,
    });
    expect(forModel?.mediaType).toBe("application/pdf");
    expect(forModel?.filename).toBe("Quarterly report.docx");
    expect(same(forModel?.data, model ?? new Uint8Array())).toBe(true);

    // The download is the file the user attached.
    const response = await get(alice.browser, created.id);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(DOCX);
    expect(response.headers.get("content-disposition")).toBe(
      `attachment; filename="Quarterly report.docx"; filename*=UTF-8''Quarterly%20report.docx`,
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain(
      "sandbox",
    );
    const etag = response.headers.get("etag") ?? "";
    expect(etag).not.toBe(`"${row.contentHash}"`);
    expect(same(await bytesOf(response), original)).toBe(true);
    const again = await get(alice.browser, created.id, {
      headers: { "if-none-match": etag },
    });
    expect(again.status).toBe(304);
    const stale = await get(alice.browser, created.id, {
      headers: { "if-none-match": `"${row.contentHash}"` },
    });
    expect(stale.status).toBe(200);
    await stale.arrayBuffer();
  });

  it("names a presentation by what it is, not what it claims", async () => {
    const created = await uploadOk(alice.browser, fixture("deck.pptx"), {
      filename: "report.docx",
    });
    expect(created).toMatchObject({
      mediaType: PPTX,
      filename: "report.pptx",
      pages: 3,
    });
    expect((await rowOf(created.id)).mediaType).toBe("application/pdf");
  });

  it("reads a workbook into text and keeps the upload", async () => {
    const original = fixture("sales.xlsx");
    const created = await uploadOk(alice.browser, original, {
      filename: "sales.xlsx",
    });
    expect(created).toMatchObject({
      mediaType: XLSX,
      filename: "sales.xlsx",
      pages: null,
      truncated: false,
    });
    const row = await rowOf(created.id);
    expect(row).toMatchObject({
      mediaType: "text/plain",
      pageCount: null,
      originalByteSize: original.byteLength,
    });
    const forModel = await loadAttachmentForModel({
      attachmentId: created.id,
      userId: alice.id,
    });
    expect(forModel?.mediaType).toBe("text/plain");
    expect(new TextDecoder().decode(forModel?.data)).toBe(
      'Excel workbook with 1 sheet.\n\nSheet 1 of 1: "data" (cells A1:D4)\nRegion,Q1,Q2,Date\nEMEA,120,141,2026-01-31\nAPAC,80,97,2026-02-28\n"Line\nbreak, comma",1.5,261,2026-03-31\n',
    );
    const response = await get(alice.browser, created.id);
    expect(response.headers.get("content-type")).toBe(XLSX);
    expect(same(await bytesOf(response), original)).toBe(true);
  });

  it("stores UTF-8 text as uploaded, and serves it only as a download", async () => {
    const original = fixture("sales.csv");
    const created = await uploadOk(alice.browser, original, {
      filename: "sales.csv",
      headers: { "content-type": "text/html" },
    });
    expect(created).toMatchObject({
      mediaType: "text/csv",
      filename: "sales.csv",
      size: original.byteLength,
      truncated: false,
    });
    const row = await rowOf(created.id);
    expect(row).toMatchObject({
      mediaType: "text/plain",
      originalKey: null,
      originalByteSize: null,
    });
    const forModel = await loadAttachmentForModel({
      attachmentId: created.id,
      userId: alice.id,
    });
    expect(same(forModel?.data, original)).toBe(true);
    const response = await get(alice.browser, created.id);
    expect(response.headers.get("content-type")).toBe(
      "text/csv; charset=utf-8",
    );
    expect(response.headers.get("content-disposition")).toMatch(
      /^attachment; /,
    );
    expect(response.headers.get("etag")).toBe(`"${row.contentHash}"`);
    expect(same(await bytesOf(response), original)).toBe(true);
  });

  it("re-encodes Windows-1252 text to UTF-8 and keeps the upload", async () => {
    const original = latin1("Name;Preis\nCafé;5 \u0080\n");
    const created = await uploadOk(alice.browser, original, {
      filename: "prices.txt",
    });
    expect(created.mediaType).toBe("text/plain");
    const row = await rowOf(created.id);
    expect(
      new TextDecoder().decode(
        (await storedBytes(row.storageKey)) ?? undefined,
      ),
    ).toBe("Name;Preis\nCafé;5 €\n");
    expect(same(await storedBytes(row.originalKey), original)).toBe(true);
    const response = await get(alice.browser, created.id);
    expect(response.headers.get("content-type")).toBe("text/plain");
    expect(same(await bytesOf(response), original)).toBe(true);
  });

  it("takes JSON, HTML and code, and never serves HTML as a page", async () => {
    const cases = [
      ["data.json", "data.json", "application/json", "application/json"],
      ["page.htm", "page.html", "text/html", "text/plain"],
      ["feed.xml", "feed.xml", "application/xml", "text/plain"],
      ["main.py", "main.py.txt", "text/plain", "text/plain"],
    ] as const;
    for (const [filename, stored, mediaType, served] of cases) {
      const body = new TextEncoder().encode(`<script>1</script> ${filename}`);
      const created = await uploadOk(alice.browser, body, { filename });
      expect(created).toMatchObject({ mediaType, filename: stored });
      expect((await rowOf(created.id)).mediaType).toBe("text/plain");
      const response = await get(alice.browser, created.id);
      expect(response.headers.get("content-type")).toBe(
        `${served}; charset=utf-8`,
      );
      expect(response.headers.get("content-disposition")).toMatch(
        /^attachment; /,
      );
      expect(same(await bytesOf(response), body)).toBe(true);
    }
  });

  it("cuts a long text file and says so", async () => {
    const original = new TextEncoder().encode(
      Array.from({ length: 60_000 }, (_, index) => `row ${index}`).join("\n"),
    );
    const created = await uploadOk(alice.browser, original, {
      filename: "log.md",
    });
    expect(created).toMatchObject({
      mediaType: "text/markdown",
      truncated: true,
    });
    const row = await rowOf(created.id);
    expect(row.byteSize).toBeLessThanOrEqual(400 * 1024);
    expect(row.originalByteSize).toBe(original.byteLength);
    const text = new TextDecoder().decode(
      (await storedBytes(row.storageKey)) ?? undefined,
    );
    expect(text).toMatch(/\[Cut: .* of 60000 are shown\.\]\n$/);
  });

  it("refuses files the converter must never see, and leaves nothing behind", async () => {
    const rowsBefore = await rowCount(alice.id);
    const cases = [
      [
        "password-protected.docx",
        fixture("password-protected.docx"),
        400,
        "encrypted_file",
      ],
      ["legacy.doc", fixture("legacy.doc"), 415, "unsupported_type"],
      ["legacy.docx", fixture("legacy.doc"), 415, "unsupported_type"],
      [
        "random.docx",
        new Uint8Array(randomBytes(4096)),
        415,
        "unsupported_type",
      ],
      [
        "binary.csv",
        new Uint8Array([0, 1, 2, 3, 0, 0]),
        415,
        "unsupported_type",
      ],
    ] as const;
    for (const [filename, body, status, code] of cases) {
      const response = await upload(alice.browser, body, { filename });
      expect([filename, response.status]).toEqual([filename, status]);
      expect(await errorOf(response)).toBe(code);
    }
    expect(await rowCount(alice.id)).toBe(rowsBefore);
  });

  it("refuses a document built to exhaust the converter, before it is sent", async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    const spy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((input, init) => {
        calls.push(String(input instanceof Request ? input.url : input));
        return realFetch(input, init);
      });
    try {
      const rowsBefore = await rowCount(alice.id);
      // More markup than the converter has memory for.
      const huge = buildZip([
        { name: "[Content_Types].xml", data: "<Types/>" },
        {
          name: "word/document.xml",
          data: "<w:p/>".repeat(Math.ceil(MAX_CONVERSION_MARKUP_BYTES / 6) + 1),
        },
      ]);
      const tooMuch = await upload(alice.browser, huge, {
        filename: "huge.docx",
      });
      expect(tooMuch.status).toBe(422);
      expect(await errorOf(tooMuch)).toBe("conversion_failed");

      // An entry that holds more than its directory declares.
      const lying = Buffer.from(
        buildZip([
          { name: "[Content_Types].xml", data: "<Types/>" },
          { name: "word/document.xml", data: "<w:p/>".repeat(50_000) },
        ]),
      );
      const at = lying.lastIndexOf(Buffer.from("word/document.xml")) - 46;
      lying.writeUInt32LE(100, at + 24);
      const dishonest = await upload(alice.browser, new Uint8Array(lying), {
        filename: "lying.docx",
      });
      expect(dishonest.status).toBe(400);
      expect(await errorOf(dishonest)).toBe("invalid_file");

      expect(calls.filter((url) => url.includes("/forms/"))).toEqual([]);
      expect(await rowCount(alice.id)).toBe(rowsBefore);
    } finally {
      spy.mockRestore();
    }
  });

  it("refuses a PDF or a document over the page limit", async () => {
    const tooLong = await upload(alice.browser, pdf("", 101));
    expect(tooLong.status).toBe(413);
    expect(await errorOf(tooLong)).toBe("too_many_pages");
    const ok = await uploadOk(alice.browser, pdf("", 100));
    expect(ok.pages).toBe(100);
    const longDocument = await upload(alice.browser, docxWithPages(110), {
      filename: "long.docx",
    });
    expect(longDocument.status).toBe(413);
    expect(await errorOf(longDocument)).toBe("too_many_pages");
  });

  it("answers 503 when the converter is unreachable, and stores nothing", async () => {
    const realFetch = globalThis.fetch;
    const { env } = await import("@/env");
    // A port that was free a moment ago: a real connection refused.
    const closed = await freePort();
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      return realFetch(
        url.startsWith(env.DOCUMENT_CONVERTER_URL)
          ? url.replace(
              env.DOCUMENT_CONVERTER_URL,
              `http://127.0.0.1:${closed}`,
            )
          : input,
        init,
      );
    });
    try {
      const rowsBefore = await rowCount(alice.id);
      for (const [filename, body] of [
        ["report.docx", fixture("report.docx")],
        ["scan.pdf", pdf()],
      ] as const) {
        const response = await upload(alice.browser, body, { filename });
        expect(response.status).toBe(503);
        expect(await errorOf(response)).toBe("converter_unavailable");
        expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
      }
      expect(await rowCount(alice.id)).toBe(rowsBefore);
      // Files that need no converter still upload.
      expect(
        (
          await upload(alice.browser, fixture("sales.csv"), {
            filename: "sales.csv",
          })
        ).status,
      ).toBe(201);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("deletes the kept upload with its attachment", async () => {
    const loose = await uploadOk(alice.browser, fixture("sales.xlsx"), {
      filename: "a.xlsx",
    });
    const looseRow = await rowOf(loose.id);
    expect((await remove(alice.browser, loose.id)).status).toBe(204);
    expect(await storedBytes(looseRow.storageKey)).toBeNull();
    expect(await storedBytes(looseRow.originalKey)).toBeNull();

    const linked = await uploadOk(alice.browser, fixture("report.docx"), {
      filename: "b.docx",
    });
    const linkedRow = await rowOf(linked.id);
    const chatId = crypto.randomUUID();
    await linkAttachmentsToMessage({
      userId: alice.id,
      chatId,
      messageId: crypto.randomUUID(),
      attachmentIds: [linked.id],
    });
    expect(await deleteChatAttachments({ chatId, userId: alice.id })).toBe(1);
    expect(await storedBytes(linkedRow.storageKey)).toBeNull();
    expect(await storedBytes(linkedRow.originalKey)).toBeNull();

    const old = await uploadOk(alice.browser, fixture("sales.xlsx"), {
      filename: "c.xlsx",
    });
    const oldRow = await rowOf(old.id);
    await db
      .update(attachment)
      .set({ createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) })
      .where(eq(attachment.id, old.id));
    await cleanupUnattachedAttachments();
    expect(await storedBytes(oldRow.originalKey)).toBeNull();
  });
});
