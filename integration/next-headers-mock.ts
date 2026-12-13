/*
 * Stand-in for `next/headers` so server code that reads the request
 * (`requireApiUser()`, server actions, route handlers) runs in the test
 * process. Install in a test file with:
 *
 *   vi.mock("next/headers", () => import("./next-headers-mock"));
 */

let current = new Headers();

/** The headers the next `headers()` call returns. */
export function setRequestHeaders(headers: Headers) {
  current = headers;
}

export async function headers() {
  return current;
}

export async function cookies() {
  return { get: () => undefined, getAll: () => [] };
}
