import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it } from "vitest";
import {
  adjustRewrittenResponse,
  guardRequest,
  HIDDEN_API_PATH,
  HIDDEN_NOT_FOUND_PATH,
  isExpectedAuthorization,
  isLoopbackIp,
  normalizeIp,
  PEER_IP_HEADER,
  REFUSED_PATH,
  smugglesWorkflowRoute,
  targetsWorkflowRoutes,
} from "@/request-guard/guard";

const EXPECTED = `Basic ${Buffer.from("workflow:s3cret").toString("base64")}`;

function fakeRequest(url: string, headers: [string, string][]) {
  const request = {
    url,
    rawHeaders: headers.flat(),
    headers: Object.fromEntries(
      headers.map(([name, value]) => [name.toLowerCase(), value]),
    ),
  };
  return request as unknown as IncomingMessage;
}

function response(): ServerResponse {
  const created = new ServerResponse(new IncomingMessage(new Socket()));
  adjustRewrittenResponse(created);
  return created;
}

describe("request guard", () => {
  it("normalizes peer addresses", () => {
    expect(normalizeIp("::ffff:127.0.0.1")).toBe("127.0.0.1");
    expect(normalizeIp("::1")).toBe("::1");
    expect(normalizeIp("2001:DB8::1")).toBe("2001:db8::1");
    expect(normalizeIp(undefined)).toBeNull();
    expect(normalizeIp("not an ip")).toBeNull();
    expect(isLoopbackIp("127.0.0.1")).toBe(true);
    expect(isLoopbackIp("127.8.9.10")).toBe(true);
    expect(isLoopbackIp("::1")).toBe(true);
    expect(isLoopbackIp("192.168.0.10")).toBe(false);
    expect(isLoopbackIp("::ffff:7f00:1")).toBe(false);
    expect(isLoopbackIp(null)).toBe(false);
  });

  it("recognizes every spelling of the workflow routes", () => {
    for (const url of [
      "/.well-known/workflow/v1/flow",
      "/.well-known/workflow/v1/flow?__health",
      "/.well-known/workflow/v1/webhook/abc",
      "/.WELL-KNOWN/Workflow/v1/flow",
      "/%2ewell-known/workflow/v1/flow",
      "/%252ewell-known%252fworkflow/v1/flow",
      "//.well-known//workflow/v1/flow",
      "/x/../.well-known/workflow/v1/flow",
      "/.well-known/workflow/v1/flow.rsc",
      "http://example.com/.well-known/workflow/v1/flow",
    ]) {
      expect(targetsWorkflowRoutes(url), url).toBe(true);
    }
    for (const url of [
      "/",
      "/api/chat",
      "/.well-known/security.txt",
      "/api/chat?next=/.well-known/workflow",
    ]) {
      expect(targetsWorkflowRoutes(url), url).toBe(false);
    }
  });

  it("compares the credential exactly", () => {
    expect(isExpectedAuthorization(EXPECTED, EXPECTED)).toBe(true);
    expect(isExpectedAuthorization(undefined, EXPECTED)).toBe(false);
    expect(isExpectedAuthorization(`${EXPECTED}x`, EXPECTED)).toBe(false);
    expect(isExpectedAuthorization(EXPECTED.toLowerCase(), EXPECTED)).toBe(
      false,
    );
  });

  it("lets the worker's own delivery through, without its credential", () => {
    for (const peer of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      const request = fakeRequest("/.well-known/workflow/v1/flow", [
        ["Authorization", EXPECTED],
      ]);
      guardRequest(request, { remoteAddress: peer }, EXPECTED);
      expect(request.url).toBe("/.well-known/workflow/v1/flow");
      expect(request.headers.authorization).toBeUndefined();
      expect(request.rawHeaders).not.toContain("Authorization");
    }
  });

  it("refuses a workflow request without the credential or from elsewhere", () => {
    const cases: [string, [string, string][]][] = [
      ["127.0.0.1", []],
      ["127.0.0.1", [["authorization", "Basic d29ya2Zsb3c6d3Jvbmc="]]],
      ["192.168.0.110", [["authorization", EXPECTED]]],
      ["172.17.0.1", [["authorization", EXPECTED]]],
      ["203.0.113.7", [["authorization", EXPECTED]]],
    ];
    for (const [peer, headers] of cases) {
      const request = fakeRequest("/.well-known/workflow/v1/flow", headers);
      guardRequest(request, { remoteAddress: peer }, EXPECTED);
      expect(request.url, peer).toBe(REFUSED_PATH);
      expect(request.headers.authorization).toBeUndefined();
    }
  });

  it("records the peer address and drops a client-sent copy", () => {
    const request = fakeRequest("/api/auth/sign-in/email", [
      ["X-App-Peer-IP", "198.51.100.1"],
      ["x-app-peer-ip", "198.51.100.2"],
      ["Authorization", "Bearer kept"],
    ]);
    guardRequest(request, { remoteAddress: "::ffff:203.0.113.7" }, EXPECTED);
    expect(request.url).toBe("/api/auth/sign-in/email");
    expect(request.headers[PEER_IP_HEADER]).toBe("203.0.113.7");
    expect(request.rawHeaders).toEqual([
      "Authorization",
      "Bearer kept",
      PEER_IP_HEADER,
      "203.0.113.7",
    ]);
    // Other routes keep their Authorization header.
    expect(request.headers.authorization).toBe("Bearer kept");
  });

  it("answers a request without a page with a plain, uncached 404", () => {
    const refused = response();
    refused.setHeader(
      "x-middleware-rewrite",
      `/bn${HIDDEN_NOT_FOUND_PATH}?_rsc=1`,
    );
    refused.setHeader("x-nextjs-rewritten-path", `/bn${HIDDEN_NOT_FOUND_PATH}`);
    refused.appendHeader("x-nextjs-rewritten-query", "_rsc=1");
    refused.setHeader("content-type", "text/html");
    refused.setHeader("cache-control", "s-maxage=31536000");
    refused.setHeader("location", "/admin?_rsc=abc");
    refused.writeHead(307, { "x-nextjs-rewritten-path": "/x" });
    expect(refused.statusCode).toBe(404);
    expect(refused.statusMessage).toBe("Not Found");
    expect(refused.getHeader("location")).toBeUndefined();
    expect(refused.getHeaders()).toEqual({
      "content-type": "text/html",
      "cache-control":
        "private, no-cache, no-store, max-age=0, must-revalidate",
    });
  });

  it("refuses the image optimizer a workflow route", () => {
    for (const url of [
      "/_next/image?w=640&q=75&url=%2F.well-known%2Fworkflow%2Fv1%2Fflow",
      "/_next/image?url=%2F%252ewell-known%2Fworkflow%2Fv1%2Fflow&w=640&q=75",
      "http://app.test/_next/image/?url=/.well-known/workflow/v1/flow",
    ]) {
      expect(smugglesWorkflowRoute(url), url).toBe(true);
      const request = fakeRequest(url, []);
      guardRequest(request, { remoteAddress: "203.0.113.7" }, EXPECTED);
      expect(request.url).toBe(REFUSED_PATH);
    }
    expect(
      smugglesWorkflowRoute(
        "/_next/image?url=%2F_next%2Fstatic%2Fmedia%2Fa.png&w=640&q=75",
      ),
    ).toBe(false);
    expect(smugglesWorkflowRoute("/api/chat?next=/.well-known/workflow")).toBe(
      false,
    );
  });

  it("only takes the rewrite's traces off a hidden API answer", () => {
    const hidden = response();
    hidden.setHeader("x-middleware-rewrite", HIDDEN_API_PATH);
    hidden.setHeader("x-nextjs-rewritten-path", HIDDEN_API_PATH);
    hidden.setHeader("cache-control", "no-store");
    hidden.writeHead(404);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.getHeaders()).toEqual({ "cache-control": "no-store" });
  });

  it("varies a localized page by the headers that chose its answer", () => {
    const page = response();
    page.setHeader("x-middleware-rewrite", "/bn/settings");
    page.setHeader("vary", "rsc, Accept-Encoding");
    page.writeHead(200);
    expect(page.statusCode).toBe(200);
    expect(page.getHeader("vary")).toBe(
      "rsc, Accept-Encoding, Cookie, Accept-Language, Accept",
    );

    const already = response();
    already.setHeader("x-middleware-rewrite", "/en");
    already.setHeader("vary", "cookie");
    already.writeHead(200);
    expect(already.getHeader("vary")).toBe("cookie, Accept-Language, Accept");
  });

  it("leaves every other response alone", () => {
    // A page whose path merely contains the hidden one, and a response
    // that was not rewritten at all.
    const other = response();
    const path = `/en/chat${HIDDEN_NOT_FOUND_PATH}`;
    other.setHeader("x-middleware-rewrite", path);
    other.setHeader("x-nextjs-rewritten-path", path);
    other.writeHead(200);
    expect(other.statusCode).toBe(200);
    expect(other.getHeader("x-nextjs-rewritten-path")).toBe(path);

    const plain = response();
    plain.setHeader("vary", "rsc");
    plain.writeHead(200);
    expect(plain.getHeaders()).toEqual({ vary: "rsc" });
  });
});
