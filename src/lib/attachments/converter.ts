import { log } from "@/lib/log";
import "server-only";
import { z } from "zod";
import { env } from "@/env";
import { DOCUMENT_TYPES } from "@/lib/attachments/file-types";
import {
  CONVERSION_TIMEOUT_MS,
  MAX_CONCURRENT_CONVERSIONS,
  MAX_PDF_BYTES,
} from "@/lib/attachments/limits";

/*
 * Client for the document converter (Gotenberg: LibreOffice behind HTTP;
 * the `converter` service in docker-compose.yml). It turns Word and
 * PowerPoint files into PDFs and reads a PDF's page count.
 *
 * - The converter does not validate what it is sent (random bytes named
 *   `.docx` come back as a PDF of garbage), so callers send only files they
 *   identified from the bytes, and treat what comes back as untrusted: the
 *   PDF is checked like an upload.
 * - Files go under a fixed name (`input.docx`); the user's filename never
 *   leaves the app. Nothing here logs file contents or names.
 * - At most `MAX_CONCURRENT_CONVERSIONS` requests are in flight per process;
 *   the rest wait. Waiting and the request together are bounded by
 *   `CONVERSION_TIMEOUT_MS`.
 * - Responses are read with a byte cap, never trusted for their size.
 *
 * What the converter answers (measured against 9.13.1): 200 with the PDF;
 * 400 text for a file it cannot read, naming a password-protected one;
 * 429 when its LibreOffice queue is full; 503 with "The request exceeded the
 * time limit" past its `--api-timeout`; 422 when LibreOffice runs out of
 * memory. A file that crashes LibreOffice can close the connection instead.
 */

export type ConverterFailure =
  /** The file needs a password. */
  | "password_protected"
  /** The converter could not read the file, or its output was unusable. */
  | "unreadable"
  /** The converted PDF is larger than the cap. */
  | "too_large"
  /** It took longer than `CONVERSION_TIMEOUT_MS`, or than the converter's limit. */
  | "timeout"
  /** No slot in time, or the converter's queue is full. */
  | "busy"
  /** The converter could not be reached or failed (connection refused, 5xx). */
  | "unavailable";

export class ConverterError extends Error {
  readonly failure: ConverterFailure;
  constructor(failure: ConverterFailure) {
    super(`Document converter: ${failure}`);
    this.name = "ConverterError";
    this.failure = failure;
  }
}

// --- Concurrency --------------------------------------------------------------

let active = 0;
const waiting: (() => void)[] = [];

/** Wait for a free request slot; throws `busy` if `signal` aborts first. */
async function acquireSlot(signal: AbortSignal): Promise<() => void> {
  if (active >= MAX_CONCURRENT_CONVERSIONS) {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        const index = waiting.indexOf(wake);
        if (index >= 0) {
          waiting.splice(index, 1);
        }
        reject(new ConverterError("busy"));
      };
      const wake = () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      waiting.push(wake);
    });
  } else {
    active++;
  }
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    // Hand the slot straight to the next waiter, or give it back.
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      active--;
    }
  };
}

// --- Requests -----------------------------------------------------------------

// Errors from the network layer that mean nothing is listening there.
const UNREACHABLE = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

function causeCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") {
      return code;
    }
    current = current.cause;
  }
  return undefined;
}

/** Read at most `max` bytes of a body; null when there are more. */
async function readCapped(
  response: Response,
  max: number,
): Promise<Uint8Array | null> {
  if (!response.body) {
    return new Uint8Array(0);
  }
  if (Number(response.headers.get("content-length")) > max) {
    await response.body.cancel().catch(() => undefined);
    return null;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks, received));
}

const ERROR_TEXT_BYTES = 4096;

async function errorText(response: Response): Promise<string> {
  const body = await readCapped(response, ERROR_TEXT_BYTES);
  return body ? new TextDecoder().decode(body) : "";
}

/** Map a non-200 answer to a failure. */
async function failureOf(response: Response): Promise<ConverterFailure> {
  const text = await errorText(response);
  switch (response.status) {
    case 400:
      return /password-protected/i.test(text)
        ? "password_protected"
        : "unreadable";
    case 422:
      return "unreadable";
    case 429:
      return "busy";
    case 503:
      return /time limit/i.test(text) ? "timeout" : "unavailable";
    default:
      return response.status >= 500 ? "unavailable" : "unreadable";
  }
}

/**
 * POST one file to a converter route and hand the 200 response to `read`.
 * Holds a slot and the deadline for the whole exchange, body included.
 */
async function request<T>(
  route: string,
  form: FormData,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  // Encode the form up front: a FormData body is streamed by fetch, and
  // aborting that stream mid-upload makes undici throw where nothing can
  // catch it. A plain byte body aborts cleanly.
  const encoded = new Response(form);
  const body = new Uint8Array(await encoded.arrayBuffer());
  const contentType = encoded.headers.get("content-type") ?? "";
  const signal = AbortSignal.timeout(CONVERSION_TIMEOUT_MS);
  const release = await acquireSlot(signal);
  try {
    if (signal.aborted) {
      // The slot came free just as the time ran out.
      throw new ConverterError("busy");
    }
    const response = await fetch(new URL(route, env.DOCUMENT_CONVERTER_URL), {
      method: "POST",
      headers: { "content-type": contentType },
      body,
      signal,
      redirect: "error",
    });
    if (response.status !== 200) {
      const failure = await failureOf(response);
      if (failure === "unavailable") {
        log.error(`[attachments] converter answered ${response.status}`);
      }
      throw new ConverterError(failure);
    }
    return await read(response);
  } catch (error) {
    if (error instanceof ConverterError) {
      throw error;
    }
    if (signal.aborted) {
      throw new ConverterError("timeout");
    }
    const code = causeCode(error);
    if (code !== undefined && UNREACHABLE.has(code)) {
      log.error(`[attachments] converter unreachable (${code})`);
      throw new ConverterError("unavailable");
    }
    // The connection broke mid-answer: LibreOffice crashing on this file is
    // the usual cause, and retrying the same file would crash it again.
    log.error(`[attachments] converter request failed (${code ?? "no code"})`);
    throw new ConverterError("unreadable");
  } finally {
    release();
  }
}

function fileForm(bytes: Uint8Array, name: string, type: string): FormData {
  const form = new FormData();
  form.append("files", new Blob([new Uint8Array(bytes)], { type }), name);
  return form;
}

/**
 * Image settings for a conversion. Claude scales every page image down
 * anyway, so the default costs no reading quality; `compact` is the retry
 * for a PDF that came out too large.
 */
const IMAGE_OPTIONS = {
  default: { resolution: "150", quality: "80" },
  compact: { resolution: "75", quality: "60" },
} as const;

/**
 * Convert a Word or PowerPoint file (already identified from its bytes) to a
 * PDF. Throws `ConverterError`; `too_large` when the PDF exceeds
 * `MAX_PDF_BYTES` (retry with `"compact"`).
 */
export async function convertToPdf(
  bytes: Uint8Array,
  format: "docx" | "pptx",
  images: keyof typeof IMAGE_OPTIONS = "default",
): Promise<Uint8Array> {
  const form = fileForm(
    bytes,
    `input.${format}`,
    DOCUMENT_TYPES[format].mediaType,
  );
  form.append("nativeReduceImageResolution", "true");
  form.append("nativeMaxImageResolution", IMAGE_OPTIONS[images].resolution);
  form.append("nativeQuality", IMAGE_OPTIONS[images].quality);
  return request("/forms/libreoffice/convert", form, async (response) => {
    const pdf = await readCapped(response, MAX_PDF_BYTES);
    if (!pdf) {
      throw new ConverterError("too_large");
    }
    return pdf;
  });
}

// The info route answers JSON keyed by the file name it was sent.
const pdfInfoSchema = z.object({
  "input.pdf": z.object({
    pages: z.number().int().nonnegative(),
    encrypted: z.boolean(),
  }),
});

const PDF_INFO_BYTES = 64 * 1024;

/**
 * Page count and encryption of a PDF (checked by `checkPdf` first). Throws
 * `ConverterError`; `unreadable` when the converter cannot parse it.
 */
export async function inspectPdf(
  bytes: Uint8Array,
): Promise<{ pages: number; encrypted: boolean }> {
  const form = fileForm(bytes, "input.pdf", "application/pdf");
  return request("/forms/pdf/info", form, async (response) => {
    const body = await readCapped(response, PDF_INFO_BYTES);
    if (!body) {
      throw new ConverterError("unreadable");
    }
    let json: unknown;
    try {
      json = JSON.parse(new TextDecoder().decode(body));
    } catch {
      throw new ConverterError("unreadable");
    }
    const parsed = pdfInfoSchema.safeParse(json);
    if (!parsed.success) {
      throw new ConverterError("unreadable");
    }
    return parsed.data["input.pdf"];
  });
}
