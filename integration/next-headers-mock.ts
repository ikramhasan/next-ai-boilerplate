import { parseCookies } from "better-auth/cookies";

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

const SESSION_COOKIE = /(?:^|;\s*)[^=;]*session_token=([^;]+)/;

/**
 * Cookies the server set, per session cookie: a test's browser keeps its own
 * jar and never sees them, so they come back with that session's requests.
 */
const given = new Map<string, Map<string, string>>();

function givenTo(requestHeaders: Headers): Map<string, string> | undefined {
  const session = SESSION_COOKIE.exec(requestHeaders.get("cookie") ?? "")?.[1];
  return session ? given.get(session) : undefined;
}

/** The cookies the server gave the session of `requestHeaders`, as sent. */
export function givenCookies(requestHeaders: Headers): string {
  return [...(givenTo(requestHeaders) ?? [])]
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

export async function headers() {
  const extra = givenCookies(current);
  if (!extra) {
    return current;
  }
  const merged = new Headers(current);
  merged.set("cookie", `${current.get("cookie")}; ${extra}`);
  return merged;
}

export async function cookies() {
  const sent = parseCookies((await headers()).get("cookie") ?? "");
  const all = [...sent].map(([name, value]) => ({ name, value }));
  return {
    get: (name: string) => all.find((cookie) => cookie.name === name),
    getAll: () => all,
    set(name: string, value: string) {
      const session = SESSION_COOKIE.exec(current.get("cookie") ?? "")?.[1];
      if (session) {
        const jar = given.get(session) ?? new Map<string, string>();
        given.set(session, jar.set(name, value));
      }
    },
  };
}
