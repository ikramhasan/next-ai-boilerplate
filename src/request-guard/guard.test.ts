import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it } from "vitest";
import {
  guardRequest,
  HIDDEN_NOT_FOUND_PATH,
  hideNotFoundRewrite,
  isExpectedAuthorization,
  isLoopbackIp,
  normalizeIp,
  PEER_IP_HEADER,
  REFUSED_PATH,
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

  it("hides that a refused admin request was rewritten, and nothing else", () => {
    const response = () => {
      const created = new ServerResponse(new IncomingMessage(new Socket()));
      hideNotFoundRewrite(created);
      return created;
    };
    const refused = response();
    refused.setHeader(
      "x-middleware-rewrite",
      `${HIDDEN_NOT_FOUND_PATH}?_rsc=1`,
    );
    refused.setHeader("x-nextjs-rewritten-path", HIDDEN_NOT_FOUND_PATH);
    refused.appendHeader("x-nextjs-rewritten-query", "_rsc=1");
    refused.setHeader("content-type", "text/html");
    expect(refused.getHeaders()).toEqual({ "content-type": "text/html" });

    // Any other rewrite keeps its headers.
    const other = response();
    other.setHeader("x-middleware-rewrite", "/somewhere");
    other.setHeader("x-nextjs-rewritten-path", "/somewhere");
    expect(other.getHeaders()).toEqual({
      "x-middleware-rewrite": "/somewhere",
      "x-nextjs-rewritten-path": "/somewhere",
    });
  });
});
