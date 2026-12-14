import { describe, expect, it } from "vitest";
import { isClientAbort } from "./client-abort";

function nodeAborted(): Error {
  // What Node's HTTP server raises while reading a body the client cut off.
  return Object.assign(new Error("aborted"), { code: "ECONNRESET" });
}

describe("isClientAbort", () => {
  it("recognises a body read the client cut off", () => {
    const request = new Request("http://localhost/");
    expect(isClientAbort(request, nodeAborted())).toBe(true);
    expect(isClientAbort(request, new DOMException("gone", "AbortError"))).toBe(
      true,
    );
  });

  it("trusts the request's own signal", () => {
    const controller = new AbortController();
    controller.abort();
    const request = new Request("http://localhost/", {
      signal: controller.signal,
    });
    expect(isClientAbort(request, new Error("anything"))).toBe(true);
  });

  it("leaves real errors alone", () => {
    const request = new Request("http://localhost/");
    expect(isClientAbort(request, new Error("aborted"))).toBe(false);
    expect(
      isClientAbort(
        request,
        Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }),
      ),
    ).toBe(false);
    expect(isClientAbort(request, new SyntaxError("Unexpected token"))).toBe(
      false,
    );
    expect(isClientAbort(request, null)).toBe(false);
  });
});
