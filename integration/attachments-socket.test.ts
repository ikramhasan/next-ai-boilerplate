import { createServer, type IncomingMessage, type Server } from "node:http";
import { connect } from "node:net";
import { Readable } from "node:stream";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeDb } from "@/db/client";
import { deleteAllUserAttachments } from "@/lib/attachments/store";
import {
  BASE,
  clearRateLimits,
  createVerifiedUser,
  deleteTestUsers,
} from "./auth-harness";
import { setRequestHeaders } from "./next-headers-mock";

/*
 * The upload route behind a real HTTP/1.1 socket (Node's parser, as under
 * `next start`), to check what a client can do with raw bytes: send more than
 * it declared, combine chunked encoding with a length, or stream without
 * one. A throwaway listener on an ephemeral port, not the app server.
 */

vi.mock("next/headers", () => import("./next-headers-mock"));
vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

let server: Server;
let port = 0;
let cookie = "";
let userId = "";

function toRequest(incoming: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (typeof value === "string") {
      headers.set(name, value);
    }
  }
  const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
  return new Request(`${BASE}${incoming.url}`, {
    method: incoming.method,
    headers,
    body: hasBody
      ? (Readable.toWeb(incoming) as ReadableStream<Uint8Array>)
      : undefined,
    duplex: "half",
  } as RequestInit);
}

beforeAll(async () => {
  await clearRateLimits();
  const user = await createVerifiedUser("attach-socket");
  userId = user.id;
  cookie = user.browser.headers().get("cookie") ?? "";
  const { POST } = await import("@/app/api/attachments/route");
  server = createServer(async (incoming, outgoing) => {
    const request = toRequest(incoming);
    setRequestHeaders(request.headers);
    const response = await POST(request, {});
    outgoing.writeHead(response.status, {
      "content-type": response.headers.get("content-type") ?? "text/plain",
      connection: "close",
    });
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  port = typeof address === "object" && address ? address.port : 0;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await deleteAllUserAttachments(userId).catch(() => undefined);
  await deleteTestUsers();
  await clearRateLimits();
  await closeDb();
});

/**
 * Send raw bytes and return everything the server answers until it closes.
 * `halfClose` also ends our side, which tells the server no more bytes are
 * coming (Node then drops the connection instead of waiting).
 */
function raw(
  head: string,
  body: Uint8Array = new Uint8Array(),
  { halfClose = false } = {},
) {
  return new Promise<string>((resolve, reject) => {
    const socket = connect(port, "127.0.0.1");
    let answer = "";
    const timer = setTimeout(() => socket.destroy(), 10_000);
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => {
      answer += chunk;
    });
    socket.on("close", () => {
      clearTimeout(timer);
      resolve(answer);
    });
    socket.on("error", reject);
    socket.write(Buffer.concat([Buffer.from(head, "latin1"), body]));
    if (halfClose) {
      socket.end();
    }
  });
}

const statusLines = (answer: string) =>
  answer.match(/^HTTP\/1\.1 \d{3}/gm)?.map((line) => line.slice(9)) ?? [];

function head(lines: Record<string, string>) {
  const all = {
    host: new URL(BASE).host,
    origin: BASE,
    cookie,
    "x-filename": "socket.png",
    ...lines,
  };
  return `POST /api/attachments HTTP/1.1\r\n${Object.entries(all)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\r\n")}\r\n\r\n`;
}

const png = async () =>
  new Uint8Array(
    await sharp({
      create: { width: 64, height: 64, channels: 3, background: "#00ff00" },
    })
      .png()
      .toBuffer(),
  );

describe("upload over a raw socket", () => {
  it("accepts a normal upload", async () => {
    const body = await png();
    const answer = await raw(
      head({ "content-length": String(body.byteLength) }),
      body,
    );
    expect(statusLines(answer)).toEqual(["201"]);
  });

  it("never hands the handler more than Content-Length bytes", async () => {
    const body = await png();
    // Extra bytes after the declared body: a pipelined second request.
    const smuggled = Buffer.from(
      "POST /api/attachments HTTP/1.1\r\nhost: x\r\ncontent-length: 5\r\n\r\n<svg>",
    );
    const answer = await raw(
      head({ "content-length": String(body.byteLength) }),
      new Uint8Array(Buffer.concat([body, smuggled])),
    );
    // The upload gets exactly the declared bytes: had the extra bytes been
    // appended to its body, the handler would have answered 413. They are
    // parsed as a separate request (dropped here: the response closes).
    expect(statusLines(answer)).toEqual(["201"]);
    // Node also rejects garbage after the declared body outright.
    const garbage = await raw(
      head({ "content-length": String(body.byteLength) }),
      new Uint8Array(Buffer.concat([body, Buffer.from("<html><script>")])),
    );
    expect(statusLines(garbage)).not.toContain("201");
  });

  it("stores nothing from a body shorter than declared", async () => {
    const body = await png();
    const answer = await raw(
      head({ "content-length": String(body.byteLength + 100) }),
      body,
      { halfClose: true },
    );
    // The client gave up: Node drops the request (the handler sees a short
    // body and answers `invalid_body`, which in-process tests check).
    expect(statusLines(answer)).not.toContain("201");
  });

  it("refuses chunked encoding without a length", async () => {
    const body = await png();
    const chunked = Buffer.concat([
      Buffer.from(`${body.byteLength.toString(16)}\r\n`),
      body,
      Buffer.from("\r\n0\r\n\r\n"),
    ]);
    const answer = await raw(
      head({ "transfer-encoding": "chunked" }),
      new Uint8Array(chunked),
    );
    expect(statusLines(answer)).toEqual(["411"]);
  });

  it("refuses chunked encoding combined with a length", async () => {
    const body = await png();
    const chunked = Buffer.concat([
      Buffer.from(`${body.byteLength.toString(16)}\r\n`),
      body,
      Buffer.from("\r\n0\r\n\r\n"),
    ]);
    const answer = await raw(
      head({
        "transfer-encoding": "chunked",
        "content-length": String(body.byteLength),
      }),
      new Uint8Array(chunked),
    );
    // Node's parser rejects the ambiguous framing before the handler runs.
    expect(statusLines(answer)).toEqual(["400"]);
    expect(answer).not.toContain("201");
  });
});
