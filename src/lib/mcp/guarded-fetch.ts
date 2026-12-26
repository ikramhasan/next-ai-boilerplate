import "server-only";
import type { LookupAddress } from "node:dns";
import { Resolver } from "node:dns/promises";
import { isIP, type LookupFunction } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { isPublicAddress } from "./address";
import { isTestOrigin } from "./config";
import { McpError } from "./errors";
import { MAX_MCP_RESPONSE_BYTES, MCP_TIMEOUTS } from "./limits";

/*
 * The only way our server talks to an address a user (or a document at such
 * an address) named: MCP requests, OAuth discovery, registration and
 * tokens alike.
 *
 * - https only.
 * - The address is checked where the socket is opened: `lookup` resolves
 *   the name, refuses it unless every answer is public, and hands the
 *   socket the very addresses it checked. A name that resolves to
 *   something else a moment later (rebinding) is checked again, because
 *   every connection resolves for itself.
 * - Redirects are never followed here (`redirect: "manual"`): whoever
 *   follows one calls this function again, with the new address.
 * - The response is counted as it is read, after decompression.
 */

class RefusedAddress extends Error {
  readonly code = "EMCPADDRESS";
}

/**
 * Not `dns.lookup`: it runs in the few threads the whole process shares, so
 * names whose servers never answer would hold up every other lookup.
 */
let resolver: Resolver | null = null;

async function resolveName(hostname: string): Promise<LookupAddress[]> {
  resolver ??= new Resolver({ timeout: 2000, tries: 2 });
  const [v4, v6] = await Promise.allSettled([
    resolver.resolve4(hostname),
    resolver.resolve6(hostname),
  ]);
  const found = [
    ...(v4.status === "fulfilled" ? v4.value : []).map((address) => ({
      address,
      family: 4,
    })),
    ...(v6.status === "fulfilled" ? v6.value : []).map((address) => ({
      address,
      family: 6,
    })),
  ];
  if (found.length === 0 && v4.status === "rejected") {
    throw v4.reason;
  }
  return found;
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  const answer = (error: Error | null, addresses: LookupAddress[]) => {
    if (error) {
      callback(error, "", 0);
      return;
    }
    const [first] = addresses;
    if (!first || addresses.some((entry) => !isPublicAddress(entry.address))) {
      callback(new RefusedAddress("Not a public address."), "", 0);
      return;
    }
    if (options.all) {
      (callback as (e: null, a: LookupAddress[]) => void)(null, addresses);
    } else {
      callback(null, first.address, first.family);
    }
  };
  resolveName(hostname).then(
    (addresses) => answer(null, addresses),
    (error: Error) => answer(error, []),
  );
};

const limits = {
  connect: { timeout: MCP_TIMEOUTS.connect },
  // A call may wait for the user in the middle: whoever makes a request
  // bounds it with a signal (`timeoutMs`, or `connection.ts`).
  headersTimeout: 0,
  bodyTimeout: 0,
  maxHeaderSize: 64 * 1024,
  // A connection is one user's: never kept for the next request.
  pipelining: 0,
  keepAliveTimeout: 1,
  keepAliveMaxTimeout: 1,
} as const;

let agents: { guarded: Agent; test: Agent } | null = null;

function agentFor(url: URL): Agent {
  agents ??= {
    guarded: new Agent({
      ...limits,
      connect: { ...limits.connect, lookup: publicLookup },
    }),
    test: new Agent(limits),
  };
  return isTestOrigin(url) ? agents.test : agents.guarded;
}

/** Refuses what `lookup` never sees: another scheme, a literal address. */
function assertAllowed(url: URL): void {
  if (isTestOrigin(url)) {
    return;
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (
    url.protocol !== "https:" ||
    url.username !== "" ||
    url.password !== "" ||
    (isIP(host) !== 0 && !isPublicAddress(host))
  ) {
    throw new McpError("address-refused", { notRun: true });
  }
}

/** Bytes several responses may take together. */
export interface ByteBudget {
  left: number;
  /** Called when it is used up: the SDK would wait for a stream it cut. */
  onEmpty?: () => void;
}

/** The body, cut off with an error past `max` bytes or the shared budget. */
function counted(
  body: ReadableStream<Uint8Array>,
  max: number,
  budget: ByteBudget | undefined,
): ReadableStream<Uint8Array> {
  let seen = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (budget) {
          budget.left -= chunk.byteLength;
        }
        if (budget && budget.left < 0) {
          budget.onEmpty?.();
        }
        if (seen > max || (budget && budget.left < 0)) {
          controller.error(new McpError("too-large"));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
}

/** No connection was made, so nothing was sent. */
const NOT_CONNECTED =
  /^(ECONNREFUSED|ENOTFOUND|ENODATA|ESERVFAIL|EREFUSED|ETIMEOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|CERT_|ERR_TLS_|DEPTH_ZERO_|SELF_SIGNED_|UNABLE_TO_)/;

/** Our problem behind a failed connection, if it names one. */
function problemOf(error: unknown): McpError | null {
  let cause: unknown = error;
  for (let depth = 0; depth < 5 && cause; depth++) {
    const code = (cause as { code?: unknown }).code;
    if (code === "EMCPADDRESS") {
      return new McpError("address-refused", { notRun: true });
    }
    if (code === "UND_ERR_CONNECT_TIMEOUT") {
      return new McpError("timeout", { notRun: true });
    }
    if (typeof code === "string" && NOT_CONNECTED.test(code)) {
      return new McpError("unreachable", { notRun: true });
    }
    cause = (cause as { cause?: unknown }).cause;
  }
  return null;
}

export type McpFetch = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export function createGuardedFetch({
  maxBytes = MAX_MCP_RESPONSE_BYTES,
  budget,
  timeoutMs,
}: {
  /** Of one response. */
  maxBytes?: number;
  /** Of all of them together. */
  budget?: ByteBudget | undefined;
  /** For the whole exchange; without it the caller's signal decides. */
  timeoutMs?: number;
} = {}): McpFetch {
  return async (input, init = {}) => {
    const url = new URL(input);
    assertAllowed(url);
    const signals = [
      ...(init.signal ? [init.signal] : []),
      ...(timeoutMs ? [AbortSignal.timeout(timeoutMs)] : []),
    ];
    let response: Response;
    try {
      response = (await undiciFetch(url, {
        ...(init as Parameters<typeof undiciFetch>[1]),
        redirect: "manual",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        dispatcher: agentFor(url),
        ...(signals.length > 0 ? { signal: AbortSignal.any(signals) } : {}),
      })) as unknown as Response;
    } catch (error) {
      throw problemOf(error) ?? error;
    }
    if (!response.body) {
      return response;
    }
    const bounded = new Response(counted(response.body, maxBytes, budget), {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
    // `Response` built by hand has no address; the SDK resolves with it.
    Object.defineProperty(bounded, "url", { value: response.url });
    return bounded;
  };
}
