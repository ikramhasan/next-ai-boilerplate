import "server-only";

/*
 * Request plumbing for `POST /api/attachments`. The upload is the raw file
 * as the request body (what `fetch(url, { body: file })` sends), not
 * multipart: the byte count we cap is exactly the file, we read it as a
 * stream and stop at the cap instead of letting a form parser buffer it, and
 * there is no multipart parser in the attack surface. The filename travels
 * percent-encoded in the `X-Filename` header.
 */

export function json(
  status: number,
  body: Record<string, unknown>,
  headers?: HeadersInit,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}

/** The declared body size, or null when absent or not an integer. */
export function declaredLength(request: Request): number | null {
  const value = request.headers.get("content-length");
  if (value === null || !/^\d{1,12}$/.test(value)) {
    return null;
  }
  return Number(value);
}

export class BodyError extends Error {
  readonly code: "too_large" | "length_mismatch";
  constructor(code: "too_large" | "length_mismatch") {
    super(`Upload body rejected: ${code}`);
    this.name = "BodyError";
    this.code = code;
  }
}

/**
 * Read exactly `length` bytes of body, which the caller has already checked
 * against its cap. Memory grows with the bytes that actually arrive (a
 * client that declares 20 MB and trickles nothing holds almost nothing);
 * reading stops as soon as more arrives than declared, and a body that ends
 * short (or a client that disconnects) is refused.
 */
export async function readBody(
  request: Request,
  length: number,
): Promise<Uint8Array> {
  if (!request.body) {
    throw new BodyError("length_mismatch");
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(() => {
      throw new BodyError("length_mismatch");
    });
    if (done) {
      break;
    }
    received += value.byteLength;
    if (received > length) {
      await reader.cancel().catch(() => undefined);
      throw new BodyError("too_large");
    }
    chunks.push(value);
  }
  if (received !== length) {
    throw new BodyError("length_mismatch");
  }
  return new Uint8Array(Buffer.concat(chunks, length));
}

/*
 * Uploads in flight per user, in this server process. The hourly rate limit
 * counts requests when they start, so without this one user could open many
 * slow uploads at once and hold their bodies in memory together. Per
 * process, not global: with N instances a user gets N times the slots,
 * which still bounds memory per instance.
 */
const inFlight = new Map<string, number>();

/** Take an upload slot for `userId`; returns its release, or null if full. */
export function acquireUploadSlot(
  userId: string,
  max: number,
): (() => void) | null {
  const current = inFlight.get(userId) ?? 0;
  if (current >= max) {
    return null;
  }
  inFlight.set(userId, current + 1);
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    const remaining = (inFlight.get(userId) ?? 1) - 1;
    if (remaining > 0) {
      inFlight.set(userId, remaining);
    } else {
      inFlight.delete(userId);
    }
  };
}

/** The raw filename from `X-Filename`, percent-decoded; "" if absent. */
export function filenameHeader(request: Request): string | null {
  const value = request.headers.get("x-filename");
  if (value === null) {
    return "";
  }
  if (value.length > 2048) {
    return null;
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
