import { APICallError, RetryError } from "ai";
import { describe, expect, it } from "vitest";
import {
  isAbortError,
  mapChatError,
  modelErrorLogLine,
  parseRetryAfter,
  portableErrorMessage,
  publicError,
  refusalError,
  STOP_REASON,
  toPortableError,
} from "./errors";

function apiError(
  status: number | undefined,
  type: string,
  message: string,
  headers: Record<string, string> = {},
) {
  return new APICallError({
    message,
    url: "https://api.anthropic.com/v1/messages",
    requestBodyValues: {},
    statusCode: status,
    responseHeaders: headers,
    responseBody: JSON.stringify({ type: "error", error: { type, message } }),
    data: { type: "error", error: { type, message } },
  });
}

describe("mapChatError", () => {
  it("maps Anthropic API errors to the UI's kinds", () => {
    const cases: [unknown, string][] = [
      [apiError(429, "rate_limit_error", "Too many"), "rate-limited"],
      [apiError(529, "overloaded_error", "Overloaded"), "overloaded"],
      [apiError(500, "api_error", "Internal"), "overloaded"],
      [
        apiError(400, "invalid_request_error", "prompt is too long: 2 > 1"),
        "context-length",
      ],
      [
        apiError(
          400,
          "invalid_request_error",
          "Your credit balance is too low",
        ),
        "spend-limit",
      ],
      [apiError(402, "billing_error", "Billing"), "spend-limit"],
      [apiError(400, "invalid_request_error", "messages: bad"), "generic"],
      [new TypeError("fetch failed"), "network"],
    ];
    for (const [error, kind] of cases) {
      expect(mapChatError(error).kind).toBe(kind);
    }
  });

  it("reads the retry-after header of a rate limit", () => {
    const mapped = mapChatError(
      apiError(429, "rate_limit_error", "slow down", { "retry-after": "17" }),
    );
    expect(mapped).toMatchObject({ kind: "rate-limited", retryAfter: 17 });
  });

  it("unwraps a RetryError to its last attempt", () => {
    const last = apiError(529, "overloaded_error", "Overloaded");
    const error = new RetryError({
      message: "Failed after 3 attempts",
      reason: "maxRetriesExceeded",
      errors: [new Error("first"), last],
    });
    expect(mapChatError(error).kind).toBe("overloaded");
  });

  it("classifies an Anthropic stream error event", () => {
    expect(
      mapChatError({ type: "overloaded_error", message: "Overloaded" }).kind,
    ).toBe("overloaded");
  });

  it("falls back to the text when serialisation dropped the fields", () => {
    expect(
      mapChatError({ name: "AI_APICallError", message: "Overloaded" }).kind,
    ).toBe("overloaded");
    expect(
      mapChatError({ name: "AI_APICallError", message: "rate limit exceeded" })
        .kind,
    ).toBe("rate-limited");
  });

  it("keeps provider text out of the user message and the run row", () => {
    const error = apiError(400, "invalid_request_error", "secret quoted text");
    const mapped = mapChatError(error);
    expect(mapped.message).not.toContain("secret");
    // The run row (admins see it) gets status, host and type only.
    expect(mapped.detail).toBe(
      "400 invalid_request_error from api.anthropic.com",
    );
    expect(publicError(mapped)).toEqual({
      kind: "generic",
      message: mapped.message,
    });
    // The provider's message goes to the server log.
    expect(modelErrorLogLine(error)).toContain("secret quoted text");
  });
});

describe("provider error detail", () => {
  function proxyError(init: {
    status: number;
    body: string;
    data?: unknown;
    message: string;
  }) {
    return new APICallError({
      message: init.message,
      url: "http://omaku.tail1234.ts.net:8317/v1/messages?beta=true",
      requestBodyValues: { messages: [{ role: "user", content: "my words" }] },
      statusCode: init.status,
      responseHeaders: { "x-api-key": "sk-ant-key", "set-cookie": "s=1" },
      responseBody: init.body,
      data: init.data,
    });
  }

  it("keeps the status, host and type of an Anthropic error", () => {
    const body = {
      type: "error",
      error: { type: "authentication_error", message: "invalid x-api-key" },
    };
    const error = proxyError({
      status: 401,
      body: JSON.stringify(body),
      data: body,
      message: "invalid x-api-key",
    });
    expect(mapChatError(error).detail).toBe(
      "401 authentication_error from omaku.tail1234.ts.net:8317",
    );
    expect(modelErrorLogLine(error)).toBe(
      "401 authentication_error from omaku.tail1234.ts.net:8317: invalid x-api-key [generic]",
    );
  });

  it("logs the body of a response that is not Anthropic's shape", () => {
    // The SDK falls back to the status text, often empty, as the message.
    const error = proxyError({
      status: 401,
      body: '{"error":"unknown token"}',
      message: "",
    });
    expect(mapChatError(error).detail).toBe(
      "401 from omaku.tail1234.ts.net:8317",
    );
    expect(modelErrorLogLine(error)).toContain('{"error":"unknown token"}');
  });

  it("never logs the request, its headers or the URL's path", () => {
    const error = proxyError({ status: 500, body: "", message: "boom" });
    const line = modelErrorLogLine(error);
    for (const leaked of ["my words", "sk-ant-key", "s=1", "/v1", "beta"]) {
      expect(line).not.toContain(leaked);
      expect(mapChatError(error).detail).not.toContain(leaked);
    }
  });

  it("names the system error when no response came", () => {
    const cause = Object.assign(
      new Error("connect ECONNREFUSED 100.64.0.7:8317"),
      { code: "ECONNREFUSED" },
    );
    const error = new APICallError({
      message: `Cannot connect to API: ${cause.message}`,
      cause,
      url: "http://omaku.tail1234.ts.net:8317/v1/messages",
      requestBodyValues: {},
      isRetryable: true,
    });
    expect(mapChatError(error)).toMatchObject({
      kind: "network",
      detail: "ECONNREFUSED from omaku.tail1234.ts.net:8317",
    });
    expect(modelErrorLogLine(error)).toContain("connect ECONNREFUSED");
  });

  it("summarises a stream error event by its type", () => {
    const mapped = mapChatError({
      type: "overloaded_error",
      statusCode: 529,
      message: "Overloaded",
    });
    expect(mapped.detail).toBe("529 overloaded_error");
  });
});

describe("toPortableError", () => {
  it("survives losing every field but the message", () => {
    const original = apiError(429, "rate_limit_error", "slow", {
      "retry-after": "30",
    });
    const portable = toPortableError(original) as Error;
    // What crossing a step boundary leaves of an error.
    const roundTripped = { name: portable.name, message: portable.message };
    expect(mapChatError(roundTripped)).toMatchObject({
      kind: "rate-limited",
      retryAfter: 30,
    });
  });

  it("carries the provider detail across a step boundary", () => {
    const portable = toPortableError(
      apiError(401, "authentication_error", "invalid x-api-key"),
    ) as Error;
    const roundTripped = { name: portable.name, message: portable.message };
    expect(mapChatError(roundTripped).detail).toBe(
      "401 authentication_error from api.anthropic.com",
    );
    expect(portable.message).not.toContain("invalid x-api-key");
  });

  it("carries an app check's kind out of a failed model step", () => {
    // `waitForActiveRun` fails a model call for lack of credits like this;
    // the runtime wraps it, and only name and message survive.
    const failed = {
      name: "FatalError",
      message: portableErrorMessage("out-of-credits", "Run wrun_1: none left"),
    };
    expect(mapChatError({ message: "step failed", cause: failed })).toEqual({
      kind: "out-of-credits",
      message:
        "Your credits ran out, so this answer stopped here. What it wrote so far is kept.",
      detail: "Run wrun_1: none left",
    });
    // Anthropic's own billing errors stay `spend-limit`.
    expect(mapChatError(apiError(402, "billing_error", "Billing")).kind).toBe(
      "spend-limit",
    );
  });

  it("leaves aborts alone", () => {
    const abort = new DOMException("Aborted", "AbortError");
    expect(toPortableError(abort)).toBe(abort);
    expect(isAbortError(abort)).toBe(true);
    expect(isAbortError(STOP_REASON)).toBe(true);
    expect(isAbortError(new Error("boom"))).toBe(false);
  });
});

describe("parseRetryAfter", () => {
  it("reads seconds, milliseconds and HTTP dates", () => {
    const now = Date.parse("2026-12-14T10:00:00Z");
    expect(parseRetryAfter({ retryAfter: "12" }, now)).toBe(12);
    expect(parseRetryAfter({ retryAfterMs: "1500" }, now)).toBe(2);
    expect(
      parseRetryAfter({ retryAfter: "Mon, 14 Dec 2026 10:01:00 GMT" }, now),
    ).toBe(60);
    expect(parseRetryAfter({ retryAfter: "soon" }, now)).toBeUndefined();
  });
});

it("reports refusals as their own kind", () => {
  expect(refusalError().kind).toBe("refused");
});
