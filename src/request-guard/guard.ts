import { randomBytes, timingSafeEqual } from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import type {
  IncomingMessage,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";
import { isIP, type Socket } from "node:net";

/*
 * The request guard: code that sees every HTTP request before Next.js does,
 * installed by `./preload.ts` (loaded with `node --import` by `pnpm dev`,
 * `pnpm start` and the Docker image), so it is in place before the server
 * accepts its first connection. It decides from the TCP connection, which a
 * client cannot fake:
 *
 * 1. The Workflow SDK's routes (`/.well-known/workflow/*`) answer only this
 *    process's own queue worker. The SDK's Postgres World does not
 *    authenticate its deliveries, so the guard does: a request for those
 *    routes must come from a loopback address and carry a random credential
 *    made when this process started, which only the worker sends (its
 *    delivery URL is `http://workflow:<credential>@localhost:<port>`, set by
 *    `configureWorkflowDeliveries`; Node sends it as Basic auth). Anything
 *    else is rewritten to a route that answers 404, before Next.js routes
 *    it: the workflow route never runs and its body is never read. Loopback
 *    alone is not enough (a reverse proxy on the same host, or a server-side
 *    request forgery, also connects from loopback), and the credential alone
 *    would be one leak away from the internet.
 * 2. The peer address of every request goes into `x-app-peer-ip`, replacing
 *    any copy the client sent. `src/lib/auth/client-ip.ts` uses it as the
 *    client IP when the app is not behind Cloudflare.
 * 3. A response the proxy rewrote to the hidden not-found path (an
 *    unknown URL, or someone who may not see the admin area) answers 404
 *    and loses the headers Next.js adds to every rewrite
 *    (`x-middleware-rewrite`, `x-nextjs-rewritten-*`), so every 404 is the
 *    same response, whatever URL asked for it; a page the proxy rewrote to
 *    its locale varies by the headers that chose it
 *    (`adjustRewrittenResponse`). Nothing else is touched.
 *
 * `src/instrumentation-node.ts` refuses to start the server without the
 * guard. Node built-ins only, and erasable TypeScript only: Node runs this
 * file itself, without Next.js's compiler.
 */

/** Set by the guard on every request; any client-sent copy is dropped. */
export const PEER_IP_HEADER = "x-app-peer-ip";

/** Answers 404 for every method and never reads the body. */
export const REFUSED_PATH = "/api/internal-only";

/**
 * Where `src/proxy.ts` rewrites every request that has no page (an
 * unknown URL, or an admin page for anyone who may not see the admin
 * area), after the locale: `/en/_not-a-route`. The not-found catch-all
 * (`app/[locale]/[...missing]`) answers it with the ordinary 404, in the
 * visitor's language, the same bytes whatever URL was asked for.
 */
export const HIDDEN_NOT_FOUND_PATH = "/_not-a-route";

/**
 * Where it rewrites a request to the admin API from anyone who may not enter
 * the admin area: an API path without a route, so the answer is the one any
 * unknown API path gets (`app/api/[...missing]`).
 */
export const HIDDEN_API_PATH = "/api/_not-a-route";

/** `/<locale>/_not-a-route` (with or without the origin), alone or with a query. */
const HIDDEN_NOT_FOUND_REWRITE = new RegExp(
  `^(?:https?://[^/]+)?/[a-z]{2}${HIDDEN_NOT_FOUND_PATH}(?:[?#]|$)`,
);

/** The same for `HIDDEN_API_PATH`. */
const HIDDEN_API_REWRITE = new RegExp(
  `^(?:https?://[^/]+)?${HIDDEN_API_PATH}(?:[?#]|$)`,
);

/** A rewrite to a page in a locale (`/bn/settings`): the proxy's work. */
const LOCALE_REWRITE = /^(?:https?:\/\/[^/]+)?\/[a-z]{2}(?:[/?#]|$)/;

const REWRITE_HEADER = "x-middleware-rewrite";
const REWRITTEN_HEADERS = new Set([
  "x-nextjs-rewritten-path",
  "x-nextjs-rewritten-query",
  // Next.js answers an RSC request whose `_rsc` hash does not match its
  // headers with a redirect to the requested URL. For a URL without a
  // page that is still the 404 (the guard sets the status), without the
  // URL in it.
  "location",
]);

/** What a not-found answer may be cached as: not at all. */
const NOT_FOUND_CACHE_CONTROL =
  "private, no-cache, no-store, max-age=0, must-revalidate";

/**
 * The request headers the proxy picks a page's answer from: the language,
 * and Markdown instead of HTML on the public site. Next.js replaces what the
 * proxy itself sets with a prerendered page's own `Vary`.
 */
const LOCALE_VARY = ["Cookie", "Accept-Language", "Accept"];

/** `vary` with the locale's request headers added (once). */
function withLocaleVary(vary: unknown): string {
  const current = (Array.isArray(vary) ? vary.join(",") : String(vary ?? ""))
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const present = new Set(current.map((part) => part.toLowerCase()));
  return [
    ...current,
    ...LOCALE_VARY.filter((name) => !present.has(name.toLowerCase())),
  ].join(", ");
}

/**
 * Finishes the responses the proxy rewrote (`src/proxy.ts`), once Next.js
 * marks them as rewritten (it sets `x-middleware-rewrite` before it
 * renders, and the `x-nextjs-rewritten-*` headers while it renders):
 *
 * - The hidden not-found path (`/<locale>/_not-a-route`, every URL without
 *   a page, and the admin area for anyone who may not see it) answers 404,
 *   never cached, without the headers that would show it was a rewrite or
 *   which URL asked for it: the same response for every such URL.
 * - The hidden API path loses those headers too and is otherwise left as it
 *   is: Next.js answers it like any API path without a route.
 * - A page rewritten to its locale varies by `Cookie`,
 *   `Accept-Language` and `Accept`, which choose the answer at the same
 *   URL, so no cache serves one visitor's to another.
 *
 * Every other response passes through untouched.
 */
export function adjustRewrittenResponse(response: ServerResponse): void {
  let hidden = false;
  let hiddenApi = false;
  let localized = false;
  const drops = (name: string, value: unknown): boolean => {
    const key = name.toLowerCase();
    if (key === REWRITE_HEADER) {
      const values = (Array.isArray(value) ? value : [value]).map(String);
      hidden ||= values.some((v) => HIDDEN_NOT_FOUND_REWRITE.test(v));
      hiddenApi ||= values.some((v) => HIDDEN_API_REWRITE.test(v));
      localized ||= values.some((v) => LOCALE_REWRITE.test(v));
      return hidden || hiddenApi;
    }
    return (hidden || hiddenApi) && REWRITTEN_HEADERS.has(key);
  };
  const setHeader = response.setHeader.bind(response);
  response.setHeader = ((name: string, value: number | string | string[]) =>
    drops(name, value)
      ? response
      : setHeader(name, value)) as ServerResponse["setHeader"];
  const appendHeader = response.appendHeader.bind(response);
  response.appendHeader = ((name: string, value: string | string[]) =>
    drops(name, value)
      ? response
      : appendHeader(name, value)) as ServerResponse["appendHeader"];
  const writeHead = response.writeHead.bind(response) as (
    ...args: unknown[]
  ) => ServerResponse;
  response.writeHead = ((...args: unknown[]) => {
    const headers = headersArgument(args, drops);
    if (hidden || hiddenApi) {
      removeRewriteHeaders(response);
    }
    if (hidden) {
      setHeader("cache-control", NOT_FOUND_CACHE_CONTROL);
      if (headers) {
        delete headers["cache-control"];
        delete headers["Cache-Control"];
      }
      response.statusCode = 404;
      // `writeHead(status, [message], [headers])`: Node's own message.
      args.splice(0, typeof args[1] === "string" ? 2 : 1, 404);
    } else if (localized) {
      setHeader("vary", withLocaleVary(response.getHeader("vary")));
    }
    return writeHead(...args);
  }) as ServerResponse["writeHead"];
}

function removeRewriteHeaders(response: ServerResponse) {
  for (const name of [REWRITE_HEADER, ...REWRITTEN_HEADERS]) {
    response.removeHeader(name);
  }
}

/** The headers object passed to `writeHead`, with dropped headers removed. */
function headersArgument(
  args: unknown[],
  drops: (name: string, value: unknown) => boolean,
): OutgoingHttpHeaders | null {
  const last = args.at(-1);
  if (!last || typeof last !== "object" || Array.isArray(last)) {
    return null;
  }
  const headers = { ...(last as OutgoingHttpHeaders) };
  for (const [name, value] of Object.entries(headers)) {
    if (drops(name, value)) {
      delete headers[name];
    }
  }
  args[args.length - 1] = headers;
  return headers;
}

/** The user name in the worker's delivery URL (the password is the secret). */
const DELIVERY_USER = "workflow";

const GUARD_KEY = Symbol.for("app.request-guard");

export interface RequestGuard {
  /**
   * Points the Workflow SDK's queue deliveries at this server's `port` over
   * loopback, with the credential. The Postgres World reads
   * `WORKFLOW_LOCAL_BASE_URL` on every delivery.
   */
  configureWorkflowDeliveries(port: number): void;
}

type GuardStore = Record<symbol, RequestGuard | undefined>;

/**
 * The guard of this process, or undefined when the preload did not run.
 * Read through a global: Next.js bundles its own copies of this module.
 */
export function installedRequestGuard(): RequestGuard | undefined {
  return (globalThis as GuardStore)[GUARD_KEY];
}

/** A socket address as a plain IP (`::ffff:1.2.3.4` becomes `1.2.3.4`). */
export function normalizeIp(address: string | undefined): string | null {
  if (!address) {
    return null;
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  const ip = mapped?.[1] ?? address;
  return isIP(ip) === 0 ? null : ip.toLowerCase();
}

export function isLoopbackIp(ip: string | null): boolean {
  if (!ip) {
    return false;
  }
  return ip === "::1" || (isIP(ip) === 4 && ip.startsWith("127."));
}

/**
 * Whether Next.js could route `url` to a workflow route. Deliberately
 * broad: percent-escapes are decoded until nothing changes (`%252e` too),
 * and any path that mentions both `.well-known` and `workflow`, in any case,
 * counts, so no dot segment, encoding, slash or case trick gets around it.
 * The query string cannot change the route and is ignored.
 */
export function targetsWorkflowRoutes(url: string): boolean {
  let path = url.split(/[?#]/, 1)[0] ?? "";
  for (let round = 0; round < 8; round += 1) {
    const decoded = path.replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (decoded === path) {
      break;
    }
    path = decoded;
  }
  const lower = path.toLowerCase();
  return lower.includes(".well-known") && lower.includes("workflow");
}

/** The image optimizer, which fetches its `url` from inside the server. */
const IMAGE_OPTIMIZER = /^(?:https?:\/\/[^/]*)?\/+_next\/+image\/*\?/i;

/**
 * Whether the image optimizer is asked for a workflow route. It calls the
 * router itself, without a connection or headers, so nothing else here (nor
 * the rewrite in `next.config.ts`) would see the request it makes.
 */
export function smugglesWorkflowRoute(url: string): boolean {
  return (
    IMAGE_OPTIMIZER.test(url) &&
    targetsWorkflowRoutes(url.slice(url.indexOf("?") + 1))
  );
}

/** Constant-time comparison of a presented `Authorization` header. */
export function isExpectedAuthorization(
  presented: string | undefined,
  expected: string,
): boolean {
  if (typeof presented !== "string") {
    return false;
  }
  const a = Buffer.from(presented);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Replaces every copy of header `name` (lowercase) with `value`, or drops it. */
function replaceHeader(
  request: IncomingMessage,
  name: string,
  value: string | null,
) {
  const raw = request.rawHeaders;
  const kept: string[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const key = raw[i] ?? "";
    if (key.toLowerCase() !== name) {
      kept.push(key, raw[i + 1] ?? "");
    }
  }
  if (value !== null) {
    kept.push(name, value);
  }
  request.rawHeaders = kept;
  delete request.headers[name];
  if (value !== null) {
    request.headers[name] = value;
  }
}

/**
 * What the guard does to one request before Next.js sees it.
 * `expectedAuthorization` is the `Authorization` value the worker sends.
 */
export function guardRequest(
  request: IncomingMessage,
  socket: Pick<Socket, "remoteAddress">,
  expectedAuthorization: string,
): void {
  const peer = normalizeIp(socket.remoteAddress);
  replaceHeader(request, PEER_IP_HEADER, peer);
  if (smugglesWorkflowRoute(request.url ?? "")) {
    request.url = REFUSED_PATH;
    return;
  }
  if (!targetsWorkflowRoutes(request.url ?? "")) {
    return;
  }
  const authorized =
    isLoopbackIp(peer) &&
    isExpectedAuthorization(
      request.headers.authorization,
      expectedAuthorization,
    );
  // The credential stops here: nothing behind the guard needs it.
  replaceHeader(request, "authorization", null);
  if (!authorized) {
    request.url = REFUSED_PATH;
  }
}

/** Installs the guard once per process; later calls return the same one. */
export function installRequestGuard(): RequestGuard {
  const store = globalThis as GuardStore;
  const existing = store[GUARD_KEY];
  if (existing) {
    return existing;
  }
  const secret = randomBytes(32).toString("base64url");
  const expected = `Basic ${Buffer.from(`${DELIVERY_USER}:${secret}`).toString("base64")}`;
  subscribe("http.server.request.start", (message) => {
    const { request, response, socket } = message as {
      request: IncomingMessage;
      response: ServerResponse;
      socket: Socket;
    };
    try {
      guardRequest(request, socket, expected);
    } catch (error) {
      // Fail closed: a request the guard could not check goes nowhere.
      request.url = REFUSED_PATH;
      console.error("[guard] could not check a request", error);
    }
    adjustRewrittenResponse(response);
  });
  const guard: RequestGuard = {
    configureWorkflowDeliveries(port) {
      // The Workflow SDK reads it from the environment, the only way to
      // give it a delivery URL (hence this file's exception in biome.json).
      process.env.WORKFLOW_LOCAL_BASE_URL = `http://${DELIVERY_USER}:${secret}@localhost:${port}`;
    },
  };
  store[GUARD_KEY] = guard;
  return guard;
}
