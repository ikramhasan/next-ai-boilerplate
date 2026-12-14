/**
 * Whether reading a request failed because the client went away (closed
 * the tab, cancelled the upload, lost the network). Node reports that as
 * `Error: aborted` with code `ECONNRESET` and aborts the request's signal.
 * It is not a server error: there is nobody left to answer, and nothing to
 * log.
 */
export function isClientAbort(request: Request, error: unknown): boolean {
  if (request.signal.aborted) {
    return true;
  }
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { code, message, name } = error as {
    code?: unknown;
    message?: unknown;
    name?: unknown;
  };
  return (
    name === "AbortError" || (code === "ECONNRESET" && message === "aborted")
  );
}

/**
 * The response for a request whose client is gone. Nobody reads it;
 * 499 ("client closed request") keeps it apart from real errors in access
 * logs.
 */
export function clientGoneResponse(): Response {
  return new Response(null, { status: 499 });
}
