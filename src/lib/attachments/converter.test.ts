import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * The converter client against a stand-in HTTP server that answers the way
 * Gotenberg 9.13.1 does (statuses and messages measured against the real
 * one), with a short deadline so timeouts are quick to test.
 */

vi.mock("server-only", () => ({}));
const settings = vi.hoisted(() => ({
  url: "http://127.0.0.1:9",
  timeoutMs: 400,
}));
vi.mock("@/env", () => ({
  env: {
    get DOCUMENT_CONVERTER_URL() {
      return settings.url;
    },
  },
}));
vi.mock("@/lib/attachments/limits", async (original) => ({
  ...(await original<typeof import("@/lib/attachments/limits")>()),
  get CONVERSION_TIMEOUT_MS() {
    return settings.timeoutMs;
  },
  MAX_CONCURRENT_CONVERSIONS: 2,
  MAX_PDF_BYTES: 1024,
}));

const { ConverterError, convertToPdf, inspectPdf } = await import(
  "@/lib/attachments/converter"
);

type Handler = (
  request: IncomingMessage,
  body: string,
  response: ServerResponse,
) => void;

let handler: Handler = (_request, _body, response) => response.end();
let inFlight = 0;
let maxInFlight = 0;
const server = createServer((request, response) => {
  inFlight++;
  maxInFlight = Math.max(maxInFlight, inFlight);
  response.on("close", () => inFlight--);
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () =>
    handler(request, Buffer.concat(chunks).toString("latin1"), response),
  );
});

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  settings.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const text = (response: ServerResponse, status: number, message: string) => {
  response.writeHead(status, { "content-type": "text/plain; charset=UTF-8" });
  response.end(message);
};

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ConverterError) {
      return error.failure;
    }
    throw error;
  }
  return "succeeded";
}

const docx = new Uint8Array([0x50, 0x4b, 3, 4]);

describe("convertToPdf", () => {
  it("sends a fixed file name and the image options, and returns the PDF", async () => {
    let seen = { url: "", body: "" };
    handler = (request, body, response) => {
      seen = { url: request.url ?? "", body };
      response.writeHead(200, { "content-type": "application/pdf" });
      response.end("%PDF-1.7 fake");
    };
    const pdf = await convertToPdf(docx, "docx", "compact");
    expect(Buffer.from(pdf).toString()).toBe("%PDF-1.7 fake");
    expect(seen.url).toBe("/forms/libreoffice/convert");
    expect(seen.body).toContain('filename="input.docx"');
    expect(seen.body).toMatch(/name="nativeMaxImageResolution"\r\n\r\n75\r\n/);
    expect(seen.body).toMatch(/name="nativeQuality"\r\n\r\n60\r\n/);
  });

  it("refuses a PDF larger than the cap", async () => {
    handler = (_request, _body, response) => {
      response.writeHead(200, { "content-type": "application/pdf" });
      response.write("x".repeat(800));
      response.end("x".repeat(800));
    };
    expect(await failure(convertToPdf(docx, "docx"))).toBe("too_large");
  });

  it.each([
    [
      400,
      "The document 'input.docx' is password-protected. Provide its password in the 'password' form field.",
      "password_protected",
    ],
    [400, "Invalid form data: form field 'x' is invalid", "unreadable"],
    [422, "LibreOffice ran out of memory", "unreadable"],
    [
      429,
      "The request queue is full. Retry shortly, or raise the limit with --chromium-max-queue-size or --libreoffice-max-queue-size.",
      "busy",
    ],
    [
      503,
      "The request exceeded the time limit. Increase it with --api-timeout, or reduce the workload.",
      "timeout",
    ],
    [503, "Service Unavailable", "unavailable"],
    [500, "Internal Server Error", "unavailable"],
  ])("maps %d %j to %s", async (status, message, expected) => {
    handler = (_request, _body, response) => text(response, status, message);
    expect(await failure(convertToPdf(docx, "pptx"))).toBe(expected);
  });

  it("times out a request that takes too long", async () => {
    handler = () => undefined; // never answers
    expect(await failure(convertToPdf(docx, "docx"))).toBe("timeout");
  });

  it("keeps two requests in flight; the rest wait, and give up as busy", async () => {
    maxInFlight = 0;
    const pending: ServerResponse[] = [];
    handler = (_request, _body, response) => pending.push(response);
    settings.timeoutMs = 1000;
    const inFlight = Array.from({ length: 2 }, () =>
      failure(convertToPdf(docx, "docx")),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(pending).toHaveLength(2);
    // These wait for a slot that comes free only after their deadline.
    settings.timeoutMs = 200;
    const waiting = Array.from({ length: 2 }, () =>
      failure(convertToPdf(docx, "docx")),
    );
    try {
      expect(await Promise.all(waiting)).toEqual(["busy", "busy"]);
      expect(pending).toHaveLength(2);
      expect(await Promise.all(inFlight)).toEqual(["timeout", "timeout"]);
      expect(maxInFlight).toBe(2);
    } finally {
      settings.timeoutMs = 400;
    }
  });

  it("hands a freed slot to the next request", async () => {
    handler = (_request, _body, response) =>
      setTimeout(() => {
        response.writeHead(200);
        response.end("%PDF");
      }, 50);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => failure(convertToPdf(docx, "docx"))),
    );
    expect(results).toEqual(Array(5).fill("succeeded"));
  });

  it("calls a refused connection unavailable", async () => {
    const url = settings.url;
    const closed = createServer();
    await new Promise<void>((resolve) =>
      closed.listen(0, "127.0.0.1", resolve),
    );
    const port = (closed.address() as AddressInfo).port;
    await new Promise((resolve) => closed.close(resolve));
    settings.url = `http://127.0.0.1:${port}`;
    try {
      expect(await failure(convertToPdf(docx, "docx"))).toBe("unavailable");
    } finally {
      settings.url = url;
    }
  });
});

describe("inspectPdf", () => {
  it("reads the page count and encryption", async () => {
    handler = (request, body, response) => {
      expect(request.url).toBe("/forms/pdf/info");
      expect(body).toContain('filename="input.pdf"');
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          "input.pdf": { pages: 3, version: "1.7", encrypted: false },
        }),
      );
    };
    expect(await inspectPdf(new Uint8Array([1]))).toEqual({
      pages: 3,
      encrypted: false,
    });
  });

  it.each([
    ["not JSON", "<html>"],
    ["the wrong shape", JSON.stringify({ "other.pdf": { pages: 1 } })],
    [
      "a negative count",
      JSON.stringify({ "input.pdf": { pages: -1, encrypted: false } }),
    ],
  ])("treats %s as unreadable", async (_label, body) => {
    handler = (_request, _body, response) => {
      response.writeHead(200);
      response.end(body);
    };
    expect(await failure(inspectPdf(new Uint8Array([1])))).toBe("unreadable");
  });

  it("calls a 400 unreadable", async () => {
    handler = (_request, _body, response) =>
      text(response, 400, "Stage 'info' failed on 'input.pdf'");
    expect(await failure(inspectPdf(new Uint8Array([1])))).toBe("unreadable");
  });
});
